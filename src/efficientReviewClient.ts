import { mergeOutlineObservations, type OutlineObservation } from './outlineObservation.ts'
import type { InspectionFrame, ObservationTrace } from './autonomousReview.ts'
import type { LocalInspectionEvidence, CameraAdjustment } from './localInspection.ts'
import type { IssueScreenshot } from './issueEvidence.ts'
import type { VisibilityStep } from './visibilityReview.ts'
import { efficientVisibility, mergeFindings, parseEfficientObservation, selectEfficientFrames, type CoveredPart, type EfficientHistory, type RecordedFinding } from './efficientReview.ts'

type ReviewOptions = {
  outlineObservations?: OutlineObservation[]
  request: (body: Record<string, unknown>) => Promise<{ result: unknown }>
  move: (target: LocalInspectionEvidence, adjustment: CameraAdjustment) => Promise<IssueScreenshot>
  relight: (screenshot: IssueScreenshot) => Promise<IssueScreenshot>
  onProgress?: (stage: string) => void
  maxRoundsPerTarget?: number
  maxRequests?: number
}
export async function inspectEfficientRegions(targets: LocalInspectionEvidence[], options: ReviewOptions) {
  let outlineObservations:OutlineObservation[]=[]
  const allFrames: InspectionFrame[] = []
  const allFindings: RecordedFinding[] = []
  const traces: ObservationTrace[] = []
  const local: LocalInspectionEvidence[] = []
  let totalMoves = 8
  const rounds = options.maxRoundsPerTarget ?? 4
  const maxRequests = options.maxRequests ?? Infinity
  let requestsUsed = 0
  for (const [targetIndex, target] of targets.entries()) {
    if (target.applicability === 'not_applicable') { local.push(target); continue }
    const trace: ObservationTrace = { targetId: target.id, region: target.region, status: 'error', steps: [] }
    traces.push(trace)
    const frames: InspectionFrame[] = []
    const history: EfficientHistory[] = []
    const visibilitySteps: VisibilityStep[] = []
    let coverage: CoveredPart[] = []
    let findings: RecordedFinding[] = []
    let stopReason = ''
    let hasRelit = false
    let selected = target.screenshot
    try {
      if (target.screenshot?.status !== 'ready' || !target.screenshot.camera) throw new Error(target.screenshot?.note || '重点部位初始定位失败')
      const regionScreenshot: IssueScreenshot = { ...target.screenshot, evidenceFraming: 'region', regionCamera: target.screenshot.camera }
      frames.push({ id: target.id + '-joint-0', targetId: target.id, screenshot: regionScreenshot })
      const relit = await options.relight(regionScreenshot)
      if (relit.status === 'ready' && relit.camera) { frames.push({ id: target.id + '-inspection-light', targetId: target.id, screenshot: { ...relit, evidenceFraming: 'region', regionCamera: regionScreenshot.camera } }); hasRelit = true }
      for (let round = 0; round < rounds; round++) {
        if (requestsUsed >= maxRequests) { stopReason = '本类请求次数已用完，按已有观察结束。'; trace.error = stopReason; break }
        options.onProgress?.('检查：' + target.region)
        const reserve = targets.slice(targetIndex + 1).filter(t => t.applicability !== 'not_applicable' && t.screenshot?.status === 'ready').length
        const remaining = Math.max(0, Math.min(rounds - 1 - round, totalMoves, maxRequests - requestsUsed - 1 - reserve))
        const inputs = selectEfficientFrames(frames, coverage, findings)
        requestsUsed++
        const payload = await options.request({ stage: 'efficient_observe', outlineObservations:mergeOutlineObservations(options.outlineObservations??[],outlineObservations), target: { id: target.id, kind: target.kind, region: target.region, headAssessment: target.headAssessment, geometryCandidateId: target.geometryCandidateId, geometry: target.geometryCandidate }, frames: inputs, history, coverage, findings, remaining, computedView: target.computedView, visibilityContext: target.visibilityReview, hasRelit })
        const result = parseEfficientObservation(payload.result, inputs, remaining, target.id, target.kind, coverage, findings, history)
        outlineObservations=mergeOutlineObservations(outlineObservations,result.outlineObservations)
        findings = mergeFindings(findings, result.findings, result.retractions)
        coverage = result.coverage
        stopReason = result.stopReason
        const current = frames.at(-1)!
        const step = { analysis: result.analysis, nextView: result.nextView, frameId: current.id, executionError: undefined as string | undefined }
        trace.steps.push(step)
        trace.coverage = coverage
        trace.qualityChecks = (payload.result as {qualityChecks?: unknown[]}).qualityChecks
        const record: EfficientHistory = { ...step, outcome: result.outcome, stopReason }
        history.push(record)
        const continued = Boolean(result.nextView) || result.supplement !== 'none'
        visibilitySteps.push({ frameId: current.id, goal: target.region, targetMatch: coverage.some(part => part.state === 'visible') ? 'yes' : 'uncertain', visibility: result.complete ? 'sufficient' : coverage.some(part => part.state === 'visible') ? 'partial' : 'unobservable', visible: coverage.filter(part => part.state === 'visible').map(part => part.part + ' @' + part.frameId).join('；'), missing: coverage.filter(part => !['visible', 'not_applicable'].includes(part.state)).map(part => part.part + '：' + part.evidence).join('；'), obstruction: '', outcome: result.outcome, outcomeReason: result.analysis, action: continued ? 'move' : result.complete ? 'finish' : 'blocked', expectedReveal: result.followup.expectedReveal, coverage, coverageComplete: result.complete, adjustment: result.nextView })
        selected = current.screenshot
        if (!continued) { trace.status = 'completed'; break }
        if (history.length >= 2 && history.slice(-2).every(item => ['unchanged', 'worse', 'failed'].includes(item.outcome))) {
          stopReason = '连续两轮未增加有效证据，停止重复搜索并保留未决状态。'
          throw new Error(stopReason)
        }
        totalMoves--
        try {
          let screenshot: IssueScreenshot
          if (result.supplement === 'inspection_light') {
            if (hasRelit) throw new Error('已提供检查照明，不重复补光')
            screenshot = await options.relight(current.screenshot)
            hasRelit = true
          } else {
            const adjustment = result.nextView!
            const source = frames.find(frame => frame.id === adjustment.sourceFrame)!
            try { screenshot = await options.move({ ...target, screenshot: source.screenshot }, adjustment) }
            catch {
              options.onProgress?.('本地尝试保守机位：' + target.region)
              screenshot = await options.move({ ...target, screenshot: source.screenshot }, { ...adjustment, yaw: adjustment.yaw * .5, pitch: adjustment.pitch * .5, zoom: Math.max(1, adjustment.zoom), reason: '保持原观察目标，缩小角度并退后避障：' + adjustment.reason })
            }
          }
          if (screenshot.status !== 'ready' || !screenshot.camera) throw new Error(screenshot.note || '补拍没有产生有效图像')
          if (frames.some(frame => frame.screenshot.detail === screenshot.detail && frame.screenshot.geometry === screenshot.geometry)) throw new Error('补拍未产生新的图像证据，不重复发送旧图')
          frames.push({ id: target.id + '-joint-' + (round + 1), targetId: target.id, screenshot: { ...screenshot, evidenceFraming: 'region', regionCamera: regionScreenshot.camera } })
        } catch (error) {
          step.executionError = record.executionError = error instanceof Error ? error.message : '补拍失败'
          visibilitySteps.at(-1)!.executionError = step.executionError
          throw error
        }
      }
    } catch (error) {
      trace.error = error instanceof Error ? error.message : '联合观察失败'
      stopReason = trace.error
    }
    allFrames.push(...frames)
    allFindings.push(...findings)
    const combinedVisibility = efficientVisibility(target.region, coverage, visibilitySteps, visibilitySteps.at(-1)?.frameId ?? target.id + '-joint-0', stopReason)
    if (target.visibilityReview) combinedVisibility.steps = [...target.visibilityReview.steps, ...visibilitySteps]
    local.push({ ...target, screenshot: selected, visibilityReview: combinedVisibility })
  }
  return { local, frames: allFrames, findings: allFindings, traces, outlineObservations }
}

