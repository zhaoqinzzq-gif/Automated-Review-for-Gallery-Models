import { agentFetch } from './agentApi'
import type { LocalInspectionEvidence } from './localInspection.ts'
import type { IssueScreenshot } from './issueEvidence.ts'
import { validateVisibility, type VisibilityStep } from './visibilityReview.ts'

export async function acquireInspectionVisibility(
  targets: LocalInspectionEvidence[],
  options: { model?: string; onProgress?: (message: string) => void },
  move: (target: LocalInspectionEvidence, adjustment: NonNullable<VisibilityStep['adjustment']>) => Promise<IssueScreenshot>,
  request: (path: string, init?: RequestInit) => Promise<Response> = agentFetch,
) {
  let remainingTotal = 8
  const results: LocalInspectionEvidence[] = []
  for (const target of targets) {
    if (target.applicability === 'not_applicable') { results.push(target); continue }
    let current = target.screenshot
    let previous: IssueScreenshot | undefined
    let frameId = `${target.id}-view-0`
    let goal = ''
    let selected = current
    let selectedFrame = frameId
    let bestRank = -1
    const steps: VisibilityStep[] = []
    let status: 'sufficient' | 'partial' | 'unobservable' | 'error' = 'unobservable'
    let stopReason = '缺少可靠定位或初始局部截图'
    try {
      if (current?.status === 'ready' && current.camera) {
        for (let attempt = 0; attempt <= 3; attempt++) {
          const remaining = Math.min(3 - attempt, remainingTotal)
          options.onProgress?.(`确认观察目标：${target.region} · 第 ${attempt + 1} 次反馈`)
          const response = await request('/api/evaluate-gallery', {
            method: 'POST', signal: AbortSignal.timeout(210000), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stage: 'visibility_review', model: options.model, visibilityInput: { targetId: target.id, region: target.region, kind: target.kind, goal, frameId, steps, remaining, computedView: target.computedView ?? null, current: { detail: current.detail, geometry: current.geometry }, previous: previous ? { detail: previous.detail, geometry: previous.geometry } : undefined } }),
          })
          const payload = await response.json()
          if (!response.ok || !payload.ok) throw new Error(payload.error ?? '取景反馈失败')
          const step = validateVisibility(payload.visibility, frameId, goal, steps.length > 0, target.kind)
          if (steps.at(-1)?.executionError && step.outcome !== 'failed') throw new Error('失败的取景动作被误报为有效观察')
          goal ||= step.goal
          steps.push(step)
          const rank = step.targetMatch === 'yes' ? step.visibility === 'sufficient' ? 3 : step.visibility === 'partial' ? 2 : 1 : 0
          if (rank > bestRank || (rank === bestRank && step.outcome === 'improved')) { selected = current; selectedFrame = frameId; bestRank = rank }
          status = step.visibility === 'sufficient' && step.targetMatch === 'yes' ? 'sufficient' : bestRank >= 2 ? 'partial' : 'unobservable'
          if (step.action !== 'move' || remaining === 0) {
            stopReason = remaining === 0 && step.action === 'move' ? '取景预算耗尽；未把未观察部分当作正常' : step.outcomeReason
            break
          }
          remainingTotal--
          previous = current
          try {
            const next = await move({ ...target, screenshot: current }, step.adjustment!)
            if (next.status !== 'ready' || !next.camera) throw new Error(next.note || '未返回有效机位')
            current = next
            frameId = `${target.id}-view-${attempt + 1}`
          } catch (error) { step.executionError = error instanceof Error ? error.message : '取景失败' }
        }
      }
    } catch (error) { status = 'error'; stopReason = error instanceof Error ? error.message : '取景反馈失败' }
    results.push({ ...target, screenshot: selected, visibilityReview: { status, goal: goal || target.region, steps, selectedFrame, stopReason } })
  }
  return results
}
