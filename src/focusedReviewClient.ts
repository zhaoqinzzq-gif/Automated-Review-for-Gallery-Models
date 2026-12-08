import { appendGeometryTargets, identifyFindings, completePolicyEvaluation } from './assessmentPolicy'
import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
import type { IssueScreenshot } from './issueEvidence'
import type { ModelView } from './modelViews'
import { inspectionTargetToIssue, type LocalInspectionEvidence } from './localInspection'
import { createIssueEvidenceImages, createComputedInspectionImages, relightInspectionImages, inspectModelResources } from './modelEvidenceRenderer'
import { acquireInspectionVisibility } from './visibilityClient'
import { reviewRequest, reviewMove } from './autonomousReviewClient'
import { toGalleryEvaluation, type InspectionFrame, type ObservationTrace, type OpenFinding } from './autonomousReview'
import { focusedRulesVersion, parseFocusedPlan, parseFocusedObservation } from './focusedReview'
import { applyAutonomousScores, readAutonomousScores } from './autonomousScoring'
import { efficientRulesVersion } from './efficientReview'
import { inspectEfficientRegions } from './efficientReviewClient'

export async function runFocusedReview(input: AiGalleryJudgeInput, images: Record<string, string>, screenshots: Partial<Record<ModelView, IssueScreenshot>>): Promise<AiGalleryJudgeResult> {
  const request = reviewRequest(input)
  const move = reviewMove(input)
  const efficient = input.reviewStrategy === 'efficient'
  const globalImages = Object.entries(images).map(([view, imageDataUrl]) => ({ view, imageDataUrl }))
  const globalFrames: InspectionFrame[] = Object.entries(screenshots).map(([view, screenshot]) => ({ id: 'global-' + view, targetId: 'whole-model', screenshot }))
  input.onProgress?.('全局观察与重点区域分流')
  const planned = await request({ stage: 'focused_plan', images: globalImages, visual: input.visual })
  const plan = parseFocusedPlan(planned.result, globalFrames, input.visual)
  const targets = appendGeometryTargets(plan.targets, input.policyContext)
  let local: LocalInspectionEvidence[] = targets
  if (targets.length) {
    const captured = await createIssueEvidenceImages(input.modelUrl, input.visual, targets.map(inspectionTargetToIssue), images, 'inspection')
    local = targets.map((target, index) => ({ ...target, screenshot: captured[index].screenshot }))
    local = await createComputedInspectionImages(input.modelUrl, input.visual, local, input.onProgress)
    local = await acquireInspectionVisibility(local, { model: input.judgeModel, onProgress: input.onProgress }, move)
  }
  const frames = [...globalFrames]
  const traces: ObservationTrace[] = [{ targetId: 'whole-model', region: '全局外观', status: 'completed', steps: [{ frameId: 'global-hero', analysis: plan.summary }] }]
  const findings: OpenFinding[] = [...plan.globalFindings]
  if (efficient) {
    const inspected = await inspectEfficientRegions(local, { request, move, onProgress: input.onProgress, relight: async screenshot => (await relightInspectionImages(input.modelUrl, [screenshot]))[0] })
    local = inspected.local
    frames.push(...inspected.frames)
    findings.push(...inspected.findings)
    traces.push(...inspected.traces)
  }
  for (const target of efficient ? [] : local.filter((entry) => entry.applicability !== 'not_applicable')) {
    const trace: ObservationTrace = { targetId: target.id, region: target.region, status: 'error', steps: [] }
    traces.push(trace)
    if (target.screenshot?.status !== 'ready' || !target.screenshot.camera) { trace.error = target.screenshot?.note ?? '重点区域未定位'; continue }
    try {
      const relit = (await relightInspectionImages(input.modelUrl, [target.screenshot]))[0]
      const currentFrames: InspectionFrame[] = [
        { id: target.id + '-quality-0', targetId: target.id, screenshot: target.screenshot },
        { id: target.id + '-inspection-light', targetId: target.id, screenshot: relit },
      ]
      frames.push(...currentFrames)
      for (let round = 0; round <= 2; round++) {
        input.onProgress?.('重点自主观察：' + target.region + ' · ' + (round + 1))
        const payload = await request({ stage: 'focused_observe', target: { id: target.id, kind: target.kind, region: target.region }, frames: currentFrames, history: trace.steps, remaining: 2 - round })
        const observation = parseFocusedObservation(payload.result, currentFrames, 2 - round, target.id)
        const step = { analysis: observation.analysis, nextView: observation.nextView, frameId: currentFrames.at(-1)!.id, executionError: undefined as string | undefined }
        trace.steps.push(step)
        if (!observation.nextView) { trace.status = 'completed'; findings.push(...observation.findings); break }
        try {
          const source = currentFrames.find((frame) => frame.id === observation.nextView!.sourceFrame)!
          const screenshot = await move({ ...target, screenshot: source.screenshot }, observation.nextView)
          const next = { id: target.id + '-quality-' + (round + 1), targetId: target.id, screenshot }
          currentFrames.push(next); frames.push(next)
        } catch (error) { step.executionError = error instanceof Error ? error.message : '补拍未完成' }
      }
    } catch (error) { trace.error = error instanceof Error ? error.message : '重点观察失败' }
  }
  input.onProgress?.('汇总全局证据与重点观察评分')
  const identified=identifyFindings(findings);findings.splice(0,findings.length,...identified)
  const scored = await request({ stage: 'score', findings, traces, images: globalImages, coverageEvidence:local.map(t=>({id:t.id,region:t.region,visibilityReview:t.visibilityReview,computedView:t.computedView})) })
  const resources = input.textureCount === undefined ? await inspectModelResources(input.modelUrl) : input
  let evaluation = applyAutonomousScores(toGalleryEvaluation({ ...scored.result, findings }, frames, traces, local, (resources.textureCount ?? 0) > 0), readAutonomousScores(scored.result))
  evaluation.rulesVersion = efficient ? efficientRulesVersion : focusedRulesVersion
  if(input.policyContext)evaluation=completePolicyEvaluation(evaluation,scored.result,input.policyContext,findings,traces,readAutonomousScores(scored.result))
  evaluation.referenceImage = scored.reference
  if (evaluation.referenceAssessment) evaluation.referenceAssessment.status = scored.reference?.status === 'available' ? 'used' : 'unavailable'
  evaluation.autonomousReview!.strategy = efficient ? 'efficient' : 'focused'
  evaluation.autonomousReview!.message = efficient ? '重点精简试验：直接在完整关键部位近景判断；质量阶段不再拉近或按缺陷重拍，必要换角保持部位范围，各问题分别记录。' : '重点区域试验：保持原取景检查；全局可见问题直接使用标准视图，局部观察结束直接记录证据。'
  evaluation.autonomousReview!.omittedRegions = plan.omitted.map((target) => target.region)
  input.onProgress?.('复用全局证据并保存关键问题特写')
  const entries = [...evaluation.issues, ...evaluation.autonomousReview!.concerns]
  const toCrop = entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.screenshot?.evidenceScope !== 'global' && entry.screenshot?.evidenceFraming !== 'region' && entry.screenshot?.defectBounds)
  if (toCrop.length) {
    const cropped = await createIssueEvidenceImages(input.modelUrl, input.visual, toCrop.map(({ entry }) => ({ ...inspectionTargetToIssue({ id: 'capture', kind: 'other', applicability: 'visible', region: entry.region, rationale: entry.screenshot?.note ?? entry.region, locations: [] }), screenshot: entry.screenshot })), images)
    toCrop.forEach(({ entry }, index) => { if (cropped[index]?.screenshot?.status === 'ready') entry.screenshot = cropped[index].screenshot })
  }
  for (const entry of entries) if (entry.screenshot) entry.screenshot.modelUrl = input.modelUrl
  return { evaluation, model: scored.model }
}

