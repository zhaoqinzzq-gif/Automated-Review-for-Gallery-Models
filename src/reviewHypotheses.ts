import { boundsSchema, validFeatureBounds, type FeaturePlan } from './featureInspection.ts'
import type { ImageBounds, IssueScreenshot } from './issueEvidence.ts'
import type { ChannelObservation } from './independentObservation.ts'

export type ReviewHypothesis = {
  id: string
  observationIds: string[]
  question: string
  visibleSignal: string
  alternative: string
  test: 'color_isolation' | 'registration' | 'normal_isolation' | 'view_change'
  supportsDefect: string
  supportsAlternative: string
  bounds: ImageBounds
}
export type HypothesisResult = {
  hypothesisId: string
  result: 'confirmed' | 'dismissed' | 'unresolved'
  evidenceSet: 'original' | 'adjusted'
  evidence: string
  alternativeCheck: string
  issueIndex: number
}
export const reviewHypothesesSchema = {
  type: 'array', maxItems: 3, items: {
    type: 'object', additionalProperties: false,
    required: ['observationIds', 'question', 'visibleSignal', 'alternative', 'test', 'supportsDefect', 'supportsAlternative', 'bounds'],
    properties: {
      observationIds: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'string' } },
      question: { type: 'string' }, visibleSignal: { type: 'string' }, alternative: { type: 'string' },
      test: { type: 'string', enum: ['color_isolation', 'registration', 'normal_isolation', 'view_change'] },
      supportsDefect: { type: 'string' }, supportsAlternative: { type: 'string' }, bounds: boundsSchema,
    },
  },
}
export const hypothesisResultsSchema = {
  type: 'array', maxItems: 3, items: {
    type: 'object', additionalProperties: false,
    required: ['hypothesisId', 'result', 'evidenceSet', 'evidence', 'alternativeCheck', 'issueIndex'],
    properties: {
      hypothesisId: { type: 'string' }, result: { type: 'string', enum: ['confirmed', 'dismissed', 'unresolved'] },
      evidenceSet: { type: 'string', enum: ['original', 'adjusted'] },
      evidence: { type: 'string' }, alternativeCheck: { type: 'string' }, issueIndex: { type: 'integer', minimum: -1, maximum: 11 },
    },
  },
}
type Target = {
  id: string
  independentObservations?: ChannelObservation[]
  screenshot?: IssueScreenshot
  alternateScreenshot?: IssueScreenshot
  initialFinding?: { hypotheses?: ReviewHypothesis[] }
}

export function validateHypotheses(value: unknown, target: Target): ReviewHypothesis[] {
  if (!Array.isArray(value) || value.length > 3) throw new Error('疑点计划格式或数量无效')
  const observations = target.independentObservations?.flatMap((record) => record.observations) ?? []
  return value.map((entry, index) => {
    for (const key of ['question', 'visibleSignal', 'alternative', 'supportsDefect', 'supportsAlternative']) {
      if (typeof entry?.[key] !== 'string' || !entry[key].trim()) throw new Error('疑点必须包含可见线索、替代解释与双向验证条件')
    }
    if (!Array.isArray(entry.observationIds) || !entry.observationIds.length || new Set(entry.observationIds).size !== entry.observationIds.length || entry.observationIds.some((id: string) => !observations.some((item) => item.id === id))) throw new Error('疑点未关联有效独立观察')
    if (!['color_isolation', 'registration', 'normal_isolation', 'view_change'].includes(entry.test)) throw new Error('疑点验证方式无效')
    if (entry.test === 'normal_isolation' && (!target.screenshot?.normalOnly || !target.screenshot?.withoutNormal)) throw new Error('法线验证缺少成对通道')
    const bounds = validFeatureBounds(entry.bounds)
    if (!bounds) throw new Error('疑点没有可靠的可见定位')
    if (!observations.some((item) => entry.observationIds.includes(item.id) && item.bounds && intersects(bounds, item.bounds))) throw new Error('疑点位置与关联观察不相交')
    return { id: `${target.id}-hypothesis-${index + 1}`, observationIds: entry.observationIds, question: entry.question.slice(0, 400), visibleSignal: entry.visibleSignal.slice(0, 700), alternative: entry.alternative.slice(0, 700), test: entry.test, supportsDefect: entry.supportsDefect.slice(0, 500), supportsAlternative: entry.supportsAlternative.slice(0, 500), bounds }
  })
}
function intersects(left: ImageBounds, right: ImageBounds) {
  return Math.min(left.x + left.width, right.x + right.width) > Math.max(left.x, right.x) && Math.min(left.y + left.height, right.y + right.height) > Math.max(left.y, right.y)
}
export function hypothesisFeaturePlans(hypotheses: ReviewHypothesis[], targetId: string): FeaturePlan[] {
  return hypotheses.map((hypothesis, index) => ({
    id: `${targetId}-feature-${index + 1}`, name: hypothesis.question, bounds: hypothesis.bounds,
    reason: `${hypothesis.visibleSignal}；待区分：${hypothesis.alternative}`,
    observationIds: hypothesis.observationIds, hypothesisId: hypothesis.id, diagnosticTest: hypothesis.test,
  }))
}
export function validateHypothesisResults(value: unknown, target: Target, resolutions: Array<{ observationId: string; result: string; issueIndex: number; evidenceSet: string }>): HypothesisResult[] {
  const hypotheses = target.initialFinding?.hypotheses ?? []
  if (!Array.isArray(value) || value.length !== hypotheses.length) throw new Error('疑点实验结果存在遗漏')
  const seen = new Set<string>()
  return value.map((entry) => {
    const hypothesis = hypotheses.find((item) => item.id === entry?.hypothesisId)
    if (!hypothesis || seen.has(entry.hypothesisId)) throw new Error('疑点实验 ID 无效或重复')
    seen.add(entry.hypothesisId)
    if (!['confirmed', 'dismissed', 'unresolved'].includes(entry.result) || !['original', 'adjusted'].includes(entry.evidenceSet)) throw new Error('疑点实验状态无效')
    for (const key of ['evidence', 'alternativeCheck']) if (typeof entry[key] !== 'string' || !entry[key].trim()) throw new Error('缺少实际实验结果或替代解释核对')
    if (entry.evidenceSet === 'adjusted' && target.alternateScreenshot?.status !== 'ready') throw new Error('疑点实验引用了未完成的机位')
    const related = resolutions.filter((item) => hypothesis.observationIds.includes(item.observationId))
    if (entry.result === 'confirmed' && !related.some((item) => item.result === 'confirmed' && item.issueIndex === entry.issueIndex && item.evidenceSet === entry.evidenceSet)) throw new Error('疑点实验确认与实际部位证据不一致')
    if (entry.result !== 'confirmed' && entry.issueIndex !== -1) throw new Error('未确认疑点不能关联缺陷')
    if (entry.result === 'dismissed' && related.some((item) => item.result !== 'explained')) throw new Error('疑点尚有未解决或确认问题，不能宣称排除')
    return { hypothesisId: entry.hypothesisId, result: entry.result, evidenceSet: entry.evidenceSet, evidence: entry.evidence.slice(0, 900), alternativeCheck: entry.alternativeCheck.slice(0, 700), issueIndex: entry.issueIndex }
  })
}
export const hypothesisInstructions = [
  'QUESTION-DRIVEN VERIFICATION: these assets are not presumed defective. Inspect appearance openly, including relationships between channels even when each channel is individually recognizable. Do not search until a fault is found. Do not assume a counterpart is faulty when another member looks good. Stop with no hypotheses if there is no concrete discrepancy.',
  'FIRST LOCAL REVIEW: return hypotheses (0-3 per target), each anchored to observationIds and a visibleSignal. State the competing alternative, the specific question, and TWO falsifiable predictions: supportsDefect and supportsAlternative. Choose a useful intervention: color_isolation (is apparent damage lighting or color?), registration (do the same semantic contours actually coincide?), normal_isolation (is the added relief incoherent or simply legitimate low-poly detail?), view_change (does perspective/occlusion explain the signal?). bounds encloses the actual signal and enough surrounding context in the ORIGINAL crop. Neither model category nor unreadable hidden pixels alone is a defect signal. A paired-member checklist is NOT the method.',
  'Request cameraAdjustment only for a view_change hypothesis that states what evidence the new angle should expose; anchor on a visible surface, not a guessed hidden part. Only one bounded adjustment. For the other tests use existing exact-camera channels. Return featurePlans=[] and hypothesisResults=[] now; the program renders the selected experiments. If no concrete signal warrants testing, hypotheses=[] is correct.',
  'FINAL REVIEW: no new hypotheses. For every prior hypothesis return hypothesisResults with actual observed evidence and alternativeCheck, selecting confirmed, dismissed, or unresolved. Compare the result to BOTH pre-recorded predictions, not a desired rejection. Inability to see is unresolved, not confirmed. Missing experiment evidence cannot support a new confident conclusion. Use the supplied images, not the previous judgement as an authority.',
  'Registration means comparing the exact SAME boundary in screen space, not that both pictures separately resemble the object. Check the combined lit material too: doubling or displaced relief can appear only when coherent color and coherent shape are superimposed. Distinguish legitimate flat painted detail, baked shadow and style from contradictory placement. A gray model missing a painted detail is not by itself wrong.',
  'Confirmed experiments must use the same issueIndex and evidenceSet as confirmed observationResolutions for that location. Dismissed means related observations are explained by actual evidence. Unresolved does not invent a defect. Do not move to a different part to manufacture corroboration. Unexpected new visible defects can still be reported through observationResolutions, but must state their actual evidence rather than claim an unperformed experiment.',
].join('\n')
