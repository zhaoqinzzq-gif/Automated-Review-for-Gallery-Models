import type { GalleryEvaluation } from './galleryEvaluation.ts'
import { pendingVisibleObservations } from './independentObservation.ts'
import type { IssueScreenshot } from './issueEvidence.ts'

function oneSentence(description: string) {
  return description.trim().match(/^[\s\S]*?[。！？!?](?:[”」])?/)?.[0] || description.trim()
}

function readyScreenshot(...screenshots: Array<IssueScreenshot | undefined>) {
  return screenshots.find((screenshot) => screenshot?.status === 'ready' && screenshot.detail) ?? screenshots.find(Boolean)
}

export function pendingDefectEvidence(evaluation: GalleryEvaluation) {
  if (evaluation.autonomousReview) return evaluation.autonomousReview.concerns
  return (evaluation.localReview?.targets ?? []).flatMap((target) => {
    const entries = new Map<string, { id: string; region: string; summary: string; screenshot?: IssueScreenshot }>()
    for (const observation of pendingVisibleObservations(target.independentObservations ?? [], target.finding?.observationResolutions)) {
      const feature = target.features?.find((item) => item.observationIds?.includes(observation.id))
      const id = feature?.id ?? observation.id
      if (entries.has(id)) continue
      entries.set(id, { id, region: observation.name, summary: oneSentence(`${observation.name}：${observation.description}`), screenshot: readyScreenshot(feature?.screenshot, target.screenshot) })
    }
    for (const feature of target.features ?? []) {
      const check = target.finding?.boundaryChecks?.find((item) => item.featureId === feature.id)
      const hypothesis = target.finding?.hypothesisResults?.find((item) => item.hypothesisId === feature.hypothesisId)
      if (entries.has(feature.id) || (check?.result !== 'uncertain' && hypothesis?.result !== 'unresolved')) continue
      const selected = hypothesis?.evidenceSet === 'adjusted' ? target.alternateScreenshot : feature.screenshot
      entries.set(feature.id, { id: feature.id, region: target.region, summary: oneSentence(check?.summary || check?.observation || hypothesis?.evidence || feature.reason), screenshot: readyScreenshot(selected, feature.screenshot, target.screenshot) })
    }
    return [...entries.values()]
  })
}

export function localEvidenceStatus(evaluation: GalleryEvaluation) {
  const review = evaluation.localReview
  const captured = review?.targets.filter((target) => target.screenshot?.status === 'ready' && target.screenshot.detail).length ?? 0
  const failed = review?.targets.filter((target) => target.applicability !== 'not_applicable' && (target.screenshot?.status !== 'ready' || !target.screenshot.detail)) ?? []
  if (!review) return '此结果没有局部核查记录，重新测评后生成。'
  if (review.status === 'error') return `局部核查失败（已保留 ${captured} 个区域截图）：${review.message}`
  if (failed.length) return `${failed.length} 个区域未成功定位或截图：${failed.map((target) => `${target.region}（${target.screenshot?.note || '未获得截图'}）`).join('；')}`
  if (review.status === 'partial' || review.targets.some((target) => target.finding?.result === 'uncertain' || target.finding?.observationResolutions?.some((item) => item.result === 'unresolved'))) return `已保存 ${captured} 个区域截图；本次只根据已见证据判断，其他范围记入观察日志。`
  return `已保存 ${captured} 个区域截图；已见部分没有记录需要展示的缺陷或具体疑点。`
}

export function visibleDefectEvidence(evaluation: GalleryEvaluation) {
  return evaluation.issues.flatMap((issue, index) => {
    if (issue.category === 'design_intent_uncertain') return []
    const related = evaluation.localReview?.targets.filter((target) => target.finding?.issueIndex === index) ?? []
    const confirmed = related.find((target) => target.finding?.result === 'confirmed')
    const resolution = evaluation.localReview?.targets.flatMap((target) => target.finding?.observationResolutions ?? []).find((entry) => entry.result === 'confirmed' && entry.issueIndex === index)
    const boundary = evaluation.localReview?.targets.flatMap((target) => target.finding?.boundaryChecks ?? []).find((check) => check.result === 'confirmed' && check.issueIndex === index)
    if (related.length && !confirmed && !boundary && !resolution) return []
    if (!confirmed && !boundary && !resolution && (issue.designIntentAmbiguity >= 0.5 || issue.floatingIntent === 'intentional_design')) return []
    const description = resolution?.summary || boundary?.summary || (evaluation.autonomousReview ? issue.screenshot?.note : undefined) || confirmed?.finding?.summary || confirmed?.finding?.correspondenceObservation || issue.rationale
    const summary = oneSentence(description)
    const resolutionTarget = evaluation.localReview?.targets.find((target) => target.finding?.observationResolutions?.includes(resolution!))
    const feature = evaluation.localReview?.targets.flatMap((target) => target.features ?? []).find((item) => item.id === boundary?.featureId)
    const selected = resolution?.evidenceSet === 'adjusted' ? resolutionTarget?.alternateScreenshot : resolutionTarget?.screenshot
    return [{ issue: { ...issue, screenshot: readyScreenshot(issue.screenshot, feature?.screenshot, selected, confirmed?.finding?.evidenceSet === 'adjusted' ? confirmed.alternateScreenshot : confirmed?.screenshot) }, index, summary: summary || `${issue.region}存在问题。` }]
  })
}
