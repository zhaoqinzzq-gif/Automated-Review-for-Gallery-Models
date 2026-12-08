import { appendGeometryTargets, identifyFindings, completePolicyEvaluation } from './assessmentPolicy'
import { agentFetch } from './agentApi'
import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
import { ensureInspectionTargets, inspectionTargetToIssue, type LocalInspectionEvidence } from './localInspection'
import { createIssueEvidenceImages, createComputedInspectionImages, createAdjustedInspectionImages, relightInspectionImages, inspectModelResources } from './modelEvidenceRenderer'
import { acquireInspectionVisibility } from './visibilityClient'
import { readOpenObservation, readOpenReview, toGalleryEvaluation, type InspectionFrame, type OpenObservation, type ObservationTrace } from './autonomousReview'
import type { CameraAdjustment } from './localInspection'
import { applyAutonomousScores, readAutonomousScores } from './autonomousScoring'

export function reviewRequest(input: AiGalleryJudgeInput) {
  return async (body: Record<string, unknown>) => {
    const send = () => agentFetch('/api/inspect-asset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(660000), body: JSON.stringify({ model: input.judgeModel, fileName: input.fileName, policyContext: input.policyContext, ...body }) })
    let response: Response
    try { response = await send() } catch {
      input.onProgress?.('观察连接中断，重试当前请求一次')
      await new Promise((resolve) => window.setTimeout(resolve, 1500))
      response = await send()
    }
    const payload = await response.json()
    if (!response.ok || !payload.ok) throw new Error(payload.error ?? '自主评审请求失败')
    return payload
  }
}

export async function runAutonomousReview(input: AiGalleryJudgeInput, images: Record<string, string>): Promise<AiGalleryJudgeResult> {
  const request = reviewRequest(input)
  const globalImages = Object.entries(images).map(([view, imageDataUrl]) => ({ view, imageDataUrl }))
  input.onProgress?.('定位关键区域（此时不评分）')
  const planned = await request({ stage: 'plan', images: globalImages })
  const targets = appendGeometryTargets(ensureInspectionTargets(planned.result.targets, input.visual), input.policyContext)
  const captured = await createIssueEvidenceImages(input.modelUrl, input.visual, targets.map(inspectionTargetToIssue), images, 'inspection')
  let local: LocalInspectionEvidence[] = targets.map((target, index) => ({ ...target, screenshot: captured[index].screenshot }))
  local = await createComputedInspectionImages(input.modelUrl, input.visual, local, input.onProgress)
  const move = reviewMove(input)
  local = await acquireInspectionVisibility(local, { model: input.judgeModel, onProgress: input.onProgress }, move)
  return finishAutonomousReview(input, images, local)
}

export function reviewMove(input: AiGalleryJudgeInput) {
  const move = async (target: LocalInspectionEvidence, adjustment: CameraAdjustment) => {
    const result = await createAdjustedInspectionImages(input.modelUrl, [{ ...target, finding: { id: target.id, result: 'uncertain', issueIndex: -1, textureObservation: '', geometryObservation: '', correspondenceObservation: '', rationale: adjustment.reason, cameraAdjustment: adjustment } }], input.onProgress)
    if (result[0].alternateScreenshot?.status !== 'ready') throw new Error(result[0].adjustmentNote ?? '移动未生成有效截图')
    return result[0].alternateScreenshot
  }
  return move
}

export async function finishAutonomousReview(input: AiGalleryJudgeInput, images: Record<string, string>, local: LocalInspectionEvidence[], previous?: { frames: InspectionFrame[]; traces: ObservationTrace[] }): Promise<AiGalleryJudgeResult> {
  if (input.textureCount === undefined) input = { ...input, ...await inspectModelResources(input.modelUrl) }
  const request = reviewRequest(input)
  const move = reviewMove(input)
  const globalImages = Object.entries(images).map(([view, imageDataUrl]) => ({ view, imageDataUrl }))
  const frames: InspectionFrame[] = previous ? previous.frames.filter((frame) => previous.traces.some((trace) => trace.targetId === frame.targetId && trace.status === 'completed')) : []
  const traces: ObservationTrace[] = previous ? previous.traces.filter((trace) => trace.status === 'completed') : []
  for (const target of local.filter((entry) => entry.applicability !== 'not_applicable' && !traces.some((trace) => trace.targetId === entry.id))) {
    const trace: ObservationTrace = { targetId: target.id, region: target.region, status: 'error', steps: [] }
    traces.push(trace)
    if (target.screenshot?.status !== 'ready' || !target.screenshot.camera) { trace.error = target.screenshot?.note ?? '区域未定位'; continue }
    const currentFrames: InspectionFrame[] = [{ id: target.id + '-quality-0', targetId: target.id, screenshot: target.screenshot }]
    const relit = (await relightInspectionImages(input.modelUrl, [target.screenshot]))[0]
    currentFrames.push({ id: target.id + '-inspection-light', targetId: target.id, screenshot: relit })
    const existing = frames.findIndex((frame) => frame.id === currentFrames[0].id)
    if (existing >= 0) frames.splice(existing, 1, currentFrames[0])
    else frames.push(currentFrames[0])
    frames.push(currentFrames[1])
    try {
      for (let round = 0; round <= 2; round++) {
        input.onProgress?.('自主观察：' + target.region + ' · ' + (round + 1))
        const payload = await request({ stage: 'observe', frames: currentFrames, history: trace.steps, remaining: 2 - round })
        const observation: OpenObservation = readOpenObservation({ ...payload.result, nextView: payload.result.nextView ? [payload.result.nextView] : [] }, currentFrames, 2 - round)
        const step = { ...observation, frameId: currentFrames.at(-1)!.id, executionError: undefined as string | undefined }
        trace.steps.push(step)
        if (!observation.nextView) { trace.status = 'completed'; break }
        try {
          const source = currentFrames.find((frame) => frame.id === observation.nextView!.sourceFrame)!
          const screenshot = await move({ ...target, screenshot: source.screenshot }, observation.nextView)
          const next = { id: target.id + '-quality-' + (round + 1), targetId: target.id, screenshot }
          currentFrames.push(next); frames.push(next)
        } catch (error) { step.executionError = error instanceof Error ? error.message : '移动失败' }
      }
    } catch (error) { trace.error = error instanceof Error ? error.message : '区域观察失败' }
  }
  if (!traces.some((trace) => trace.status === 'completed')) throw new Error('所有局部自主观察均未完成：' + traces.map((trace) => trace.error).join('；'))
  input.onProgress?.('汇总自主观察并评分')
  const findings: import('./autonomousReview').OpenFinding[] = []
  const verifiedTraces = traces.filter((trace) => trace.status === 'completed')
  for (const trace of verifiedTraces) {
    input.onProgress?.('整理问题证据：' + trace.region)
    const selectedFrames = frames.filter((frame) => frame.targetId === trace.targetId)
    const extracted = await request({ stage: 'conclude', frames: selectedFrames, traces: [trace], images: [] })
    findings.push(...extracted.result.findings)
  }
  const identified=identifyFindings(findings);findings.splice(0,findings.length,...identified)
  const concluded = await request({ stage: 'score', findings, traces, images: globalImages, coverageEvidence:local.map(t=>({id:t.id,region:t.region,visibilityReview:t.visibilityReview,computedView:t.computedView})) })
  const review = { ...readOpenReview({...concluded.result,findings:[]},frames,traces), findings }
  let evaluation = applyAutonomousScores(toGalleryEvaluation(review, frames, traces, local, (input.textureCount ?? 0) > 0), readAutonomousScores(concluded.result))
  if(input.policyContext)evaluation=completePolicyEvaluation(evaluation,concluded.result,input.policyContext,findings,traces,readAutonomousScores(concluded.result))
  evaluation.referenceImage = concluded.reference
  if (evaluation.referenceAssessment) evaluation.referenceAssessment.status = concluded.reference?.status === 'available' ? 'used' : 'unavailable'
  input.onProgress?.('保存实际机位与问题特写')
  const issues = evaluation.issues
  const concerns = evaluation.autonomousReview!.concerns
  const requests = [...issues, ...concerns.map((entry) => ({ ...inspectionTargetToIssue({ id: entry.id, kind: 'other', applicability: 'visible', region: entry.region, rationale: entry.summary, locations: [] }), screenshot: entry.screenshot }))]
  const recaptured = await createIssueEvidenceImages(input.modelUrl, input.visual, requests, images)
  evaluation = { ...evaluation, issues: issues.map((issue, index) => ({ ...issue, screenshot: recaptured[index]?.screenshot?.status === 'ready' ? recaptured[index].screenshot : issue.screenshot })), autonomousReview: { ...evaluation.autonomousReview!, concerns: concerns.map((entry, index) => ({ ...entry, screenshot: recaptured[issues.length + index]?.screenshot?.status === 'ready' ? recaptured[issues.length + index].screenshot : entry.screenshot })) } }
  for (const entry of [...evaluation.issues, ...evaluation.autonomousReview!.concerns]) if (entry.screenshot) entry.screenshot.modelUrl = input.modelUrl
  return { evaluation, model: concluded.model }
}

