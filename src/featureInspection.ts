import { normalizeIssueLocations, type ImageBounds, type IssueScreenshot } from './issueEvidence.ts'
import type { GalleryIssueEvidence } from './galleryEvaluation.ts'

export type FeaturePlan = { id: string; name: string; bounds: ImageBounds; reason: string; observationIds?: string[]; hypothesisId?: string; diagnosticTest?: 'color_isolation' | 'registration' | 'normal_isolation' | 'view_change' }
export type FeatureEvidence = FeaturePlan & { screenshot?: IssueScreenshot; board?: string }
export type BoundaryCheck = {
  featureId: string
  colorTrace: Array<{ x: number; y: number }>
  reliefTrace: Array<{ x: number; y: number }>
  reliefChannel: 'geometry' | 'normalOnly'
  relation: 'aligned' | 'mismatch' | 'painted_detail' | 'unobservable'
  observation: string
  alternativeExplanation: string
  result: 'confirmed' | 'not_confirmed' | 'uncertain'
  issueIndex: number
  summary: string
  defectBounds?: ImageBounds
}

export const boundsSchema = {
  type: 'object', additionalProperties: false, required: ['x', 'y', 'width', 'height'],
  properties: Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => [key, { type: 'number', minimum: 0, maximum: 1 }])),
}
const traceSchema = {
  type: 'array', maxItems: 4, items: {
    type: 'object', additionalProperties: false, required: ['x', 'y'],
    properties: { x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 } },
  },
}
export const featurePlansSchema = {
  type: 'array', maxItems: 3, items: {
    type: 'object', additionalProperties: false, required: ['name', 'bounds', 'reason'],
    properties: { name: { type: 'string' }, bounds: boundsSchema, reason: { type: 'string' } },
  },
}
export const boundaryChecksSchema = {
  type: 'array', maxItems: 4, items: {
    type: 'object', additionalProperties: false,
    required: ['featureId', 'colorTrace', 'reliefTrace', 'reliefChannel', 'relation', 'observation', 'alternativeExplanation', 'result', 'issueIndex', 'summary', 'defectBounds'],
    properties: {
      featureId: { type: 'string' }, colorTrace: traceSchema, reliefTrace: traceSchema,
      reliefChannel: { type: 'string', enum: ['geometry', 'normalOnly'] },
      relation: { type: 'string', enum: ['aligned', 'mismatch', 'painted_detail', 'unobservable'] },
      observation: { type: 'string' }, alternativeExplanation: { type: 'string' },
      result: { type: 'string', enum: ['confirmed', 'not_confirmed', 'uncertain'] }, issueIndex: { type: 'integer', minimum: -1, maximum: 11 },
      summary: { type: 'string' }, defectBounds: { type: 'array', maxItems: 1, items: boundsSchema },
    },
  },
}

export function validFeatureBounds(value: unknown): ImageBounds | undefined {
  if (!value || typeof value !== 'object') return undefined
  const box = normalizeIssueLocations([{ ...value, view: 'front' }], ['front'])[0]
  return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
}

export function normalizeFeaturePlans(value: unknown, targetId: string): FeaturePlan[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 3).flatMap((entry, index) => {
    const bounds = validFeatureBounds(entry?.bounds)
    if (!bounds || typeof entry.name !== 'string' || !entry.name.trim() || typeof entry.reason !== 'string' || !entry.reason.trim()) return []
    return [{ id: `${targetId}-feature-${index + 1}`, name: entry.name.slice(0, 120), bounds, reason: entry.reason.slice(0, 400) }]
  })
}

export function validateBoundaryChecks(value: unknown, features: FeatureEvidence[], issues: GalleryIssueEvidence[]): BoundaryCheck[] {
  const ready = features.filter((feature) => feature.screenshot?.status === 'ready')
  if (!Array.isArray(value) || value.length !== ready.length) throw new Error('特征核验未覆盖全部已提交特写')
  const seen = new Set<string>()
  return value.map((entry) => {
    const feature = ready.find((item) => item.id === entry?.featureId)
    if (!feature || seen.has(entry.featureId)) throw new Error('特征核验 ID 无效或重复')
    seen.add(entry.featureId)
    if (!['geometry', 'normalOnly'].includes(entry.reliefChannel) || !feature.screenshot?.[entry.reliefChannel as 'geometry' | 'normalOnly']) throw new Error('特征核验对照通道不存在')
    if (!['aligned', 'mismatch', 'painted_detail', 'unobservable'].includes(entry.relation) || !['confirmed', 'not_confirmed', 'uncertain'].includes(entry.result)) throw new Error('特征核验状态无效')
    for (const key of ['colorTrace', 'reliefTrace']) {
      if (!Array.isArray(entry[key]) || entry[key].length > 4 || entry[key].some((point: { x: number; y: number }) => !point || ![point.x, point.y].every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1))) throw new Error('特征边界坐标无效')
    }
    for (const key of ['observation', 'alternativeExplanation']) if (typeof entry[key] !== 'string' || !entry[key].trim()) throw new Error('缺少特征对照或替代解释')
    if (!Number.isInteger(entry.issueIndex) || entry.issueIndex < -1 || entry.issueIndex >= issues.length) throw new Error('特征问题关联无效')
    if (entry.result === 'confirmed' && (entry.issueIndex < 0 || issues[entry.issueIndex].category === 'design_intent_uncertain' || typeof entry.summary !== 'string' || !entry.summary.trim())) throw new Error('已确认特征没有对应问题或说明')
    const independentlyObserved = !!feature.observationIds?.length
    if (!independentlyObserved && entry.relation === 'mismatch' && entry.result === 'confirmed' && (entry.colorTrace.length < 2 || entry.reliefTrace.length < 2)) throw new Error('确认边界错位需要两组可见边界点')
    const incomplete = entry.relation === 'unobservable' || (!independentlyObserved && entry.relation === 'aligned' && (entry.colorTrace.length < 2 || entry.reliefTrace.length < 2))
    if (incomplete && entry.result === 'confirmed') throw new Error('不可观察的边界不能确认为缺陷')
    const result = incomplete ? 'uncertain' : entry.result
    return { featureId: entry.featureId, colorTrace: entry.colorTrace, reliefTrace: entry.reliefTrace, reliefChannel: entry.reliefChannel, relation: entry.relation, observation: entry.observation.slice(0, 1200), alternativeExplanation: entry.alternativeExplanation.slice(0, 1200), result, issueIndex: result === 'confirmed' ? entry.issueIndex : -1, summary: typeof entry.summary === 'string' ? entry.summary.slice(0, 240) : '', defectBounds: result === 'confirmed' ? validFeatureBounds(entry.defectBounds?.[0]) : undefined }
  })
}

export const featureInspectionInstructions = [
  'FEATURE LOCALIZATION: featurePlans=[]; the program derives experiment crops from testable hypotheses and independently localized visible incoherent/unreadable observations, up to four per region. A crop is not a defect. First local review returns boundaryChecks=[]. Missing and unlocatable parts remain explicit in the inventory; never invent their position. Normal observations without a concrete hypothesis do not require extra crops.',
  'FINAL FEATURE VERIFICATION: every supplied FEATURE sheet must receive a boundaryCheck matching its featureId. Return featurePlans=[]; do not request more images. Panels have identical cameras and framing. defectBounds is normalized to the IMAGE CONTENT within ONE panel, not the sheet or parent region. Return colorTrace=[] and reliefTrace=[]: same-call guessed polylines are not independent registration evidence. Instead use independently observed contours and actual channel images to explain the same semantic boundary, not upper versus lower rim or an internal marking versus the outer shape.',
  'Describe WHERE the boundaries agree or diverge, relative to each other and the surrounding feature. Is the color contour inside/outside/above/below the relief? Does it create a doubled outline, a feature on the wrong surface, malformed added normal relief, or missing required detail? Recognizable eyes/mouth and general placement on a face are not enough. relation=aligned needs actual correspondence; painted_detail is valid when no relief is intended; unobservable means uncertain, not a defect. Check alternativeExplanation: deliberate paint, stylized simplification, baked shading, pose, occlusion, shadows or diagnostic rendering differences. Explain observable evidence that supports or rules out this alternative; never assume an input reference is pixel-aligned.',
  'For normal-bearing low-poly surfaces, distinguish coarse geometry from normal-generated anatomy. If gray geometry lacks detail, do not penalize that alone. Look at normalOnly: does the added relief make coherent eye rims, nose or lip planes, or incorrect dents/ridges crossing semantic parts? Compare detail with withoutNormal when provided. Expected channel differences are not defects; normal-map causation requires observable faulty added relief, not mere presence of a map. For intentional flat painted features, geometric alignment may be not applicable and must not force REVIEW or REJECT.',
  'A boundaryCheck result is confirmed only for a supported defect and must link to the deduplicated final issues using issueIndex. Summary is one short Chinese sentence. defectBounds is in that FEATURE panel image, not the parent target. Unrelated issues remain governed by existing rules. Several checks of the same physical defect use the same issueIndex. Keep target finding consistent with its feature checks: confirmed specific evidence cannot coexist with a general claim that all features align. Uncertain feature checks prevent a blanket PASS but do not alone cause rejection. Do not use sample count as a score.',
  'A single visible gap between an accessory and a body does not prove complete disconnection or wrong design intent: the attachment may be outside the crop/behind the body, or deliberately suspended. Preserve uncertainty unless supplied evidence establishes both intended attachment and actual broken connection. Hidden ordinary assembly interiors need not be fully exposed to certify external appearance; request review for a concrete unresolved concern, not merely an inability to see every concealed surface.',
].join('\n')
