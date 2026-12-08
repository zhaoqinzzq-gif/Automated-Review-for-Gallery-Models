import { defectLocationFromCrop, issueLocationSchema, normalizeIssueLocations, type ImageBounds, type IssueLocation, type IssueScreenshot } from './issueEvidence.ts'
import type { GalleryEvaluation, GalleryIssueEvidence } from './galleryEvaluation.ts'
import { boundaryChecksSchema, featurePlansSchema, normalizeFeaturePlans, validateBoundaryChecks, type BoundaryCheck, type FeatureEvidence, type FeaturePlan } from './featureInspection.ts'
import { isVisibleConcern, pendingVisibleObservations, observationFeaturePlans, observationResolutionsSchema, observationsToResolve, validateObservationResolutions, type ChannelObservation, type ObservationResolution } from './independentObservation.ts'
import { reviewHypothesesSchema, hypothesisResultsSchema, validateHypotheses, validateHypothesisResults, hypothesisFeaturePlans, type ReviewHypothesis, type HypothesisResult } from './reviewHypotheses.ts'
import type { VisibilityReview } from './visibilityReview.ts'

export interface InspectionTarget {
  headAssessment?: import('./headInspection.ts').HeadAssessment
  geometryCandidateId?: string
  geometryAnchors?: number[][]
  geometryCandidate?: import('./geometryPrecheck.ts').GeometryCandidate
  id: string
  kind: 'face' | 'other'
  applicability: 'visible' | 'unobservable' | 'not_applicable'
  region: string
  rationale: string
  locations: IssueLocation[]
}

export interface InspectionFinding {
  id: string
  result: 'confirmed' | 'not_confirmed' | 'uncertain'
  textureObservation: string
  geometryObservation: string
  correspondenceObservation: string
  rationale: string
  issueIndex: number
  summary?: string
  defectLocation?: IssueLocation
  defectBounds?: ImageBounds
  visibility?: 'sufficient' | 'partial' | 'unobservable'
  visibleFeatures?: string[]
  missingFeatures?: string[]
  evidenceSet?: 'original' | 'adjusted'
  comparison?: 'geometry' | 'baseColor' | 'normalOnly' | 'withoutNormal'
  cameraAdjustment?: CameraAdjustment
  featurePlans?: FeaturePlan[]
  boundaryChecks?: BoundaryCheck[]
  observationResolutions?: ObservationResolution[]
  hypotheses?: ReviewHypothesis[]
  hypothesisResults?: HypothesisResult[]
}

export interface ComputedInspectionView {
  status: 'ready' | 'partial' | 'unlocated' | 'error'
  reason: string
  candidateCount: number
  sampledSurfaceCount: number
  visibleFraction?: number
  frontality?: number
  coverage?: number
  selectedOriginal?: boolean
}

export type CameraAdjustment = { yaw: number; pitch: number; focusX: number; focusY: number; zoom: number; reason: string }

export interface LocalInspectionEvidence extends InspectionTarget {
  computedView?: ComputedInspectionView
  visibilityReview?: VisibilityReview
  screenshot?: IssueScreenshot
  finding?: InspectionFinding
  alternateScreenshot?: IssueScreenshot
  adjustmentNote?: string
  initialFinding?: InspectionFinding
  features?: FeatureEvidence[]
  featureReviewComplete?: boolean
  independentObservations?: ChannelObservation[]
}

export interface LocalReview {
  status: 'completed' | 'partial' | 'error' | 'not_needed'
  message: string
  firstPass: { decision: string; score: number }
  targets: LocalInspectionEvidence[]
}

export const inspectionTargetsSchema = {
  type: 'array', maxItems: 4,
  items: {
    type: 'object', additionalProperties: false,
    required: ['id', 'kind', 'applicability', 'region', 'rationale', 'locations'],
    properties: {
      id: { type: 'string' }, kind: { type: 'string', enum: ['face', 'other'] },
      applicability: { type: 'string', enum: ['visible', 'unobservable', 'not_applicable'] },
      region: { type: 'string' }, rationale: { type: 'string' }, locations: issueLocationSchema,
    },
  },
}

export const localFindingsSchema = {
  type: 'array', minItems: 1, maxItems: 4,
  items: {
    type: 'object', additionalProperties: false,
    required: ['id', 'result', 'textureObservation', 'geometryObservation', 'correspondenceObservation', 'rationale', 'issueIndex', 'summary', 'defectBounds', 'visibility', 'visibleFeatures', 'missingFeatures', 'evidenceSet', 'comparison', 'cameraAdjustment', 'featurePlans', 'boundaryChecks', 'observationResolutions', 'hypotheses', 'hypothesisResults'],
    properties: {
      featurePlans: featurePlansSchema,
      boundaryChecks: boundaryChecksSchema,
      observationResolutions: observationResolutionsSchema,
      hypotheses: reviewHypothesesSchema,
      hypothesisResults: hypothesisResultsSchema,
      id: { type: 'string' }, result: { type: 'string', enum: ['confirmed', 'not_confirmed', 'uncertain'] },
      textureObservation: { type: 'string' }, geometryObservation: { type: 'string' },
      correspondenceObservation: { type: 'string' }, rationale: { type: 'string' },
      issueIndex: { type: 'integer', minimum: -1, maximum: 11 },
      summary: { type: 'string' },
      visibility: { type: 'string', enum: ['sufficient', 'partial', 'unobservable'] },
      visibleFeatures: { type: 'array', maxItems: 8, items: { type: 'string' } },
      missingFeatures: { type: 'array', maxItems: 8, items: { type: 'string' } },
      evidenceSet: { type: 'string', enum: ['original', 'adjusted'] },
      comparison: { type: 'string', enum: ['geometry', 'baseColor', 'normalOnly', 'withoutNormal'] },
      cameraAdjustment: {
        type: 'array', maxItems: 1, items: {
          type: 'object', additionalProperties: false,
          required: ['yaw', 'pitch', 'focusX', 'focusY', 'zoom', 'reason'],
          properties: {
            yaw: { type: 'number', minimum: -60, maximum: 60 }, pitch: { type: 'number', minimum: -45, maximum: 45 },
            focusX: { type: 'number', minimum: 0, maximum: 1 }, focusY: { type: 'number', minimum: 0, maximum: 1 },
            zoom: { type: 'number', minimum: 0.6, maximum: 1.3 }, reason: { type: 'string' },
          },
        },
      },
      defectBounds: {
        type: 'array', maxItems: 1,
        items: {
          type: 'object', additionalProperties: false, required: ['x', 'y', 'width', 'height'],
          properties: {
            x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 },
            width: { type: 'number', minimum: 0, maximum: 1 }, height: { type: 'number', minimum: 0, maximum: 1 },
          },
        },
      },
    },
  },
}

export function normalizeInspectionTargets(value: unknown): InspectionTarget[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 4).filter((entry) => entry && typeof entry === 'object').map((entry, index): InspectionTarget => ({
    id: `inspection-${index + 1}`,
    kind: entry.kind === 'face' ? 'face' : 'other',
    applicability: entry.applicability === 'not_applicable' && typeof entry.rationale === 'string' && entry.rationale.trim() ? 'not_applicable' : entry.applicability === 'visible' ? 'visible' : 'unobservable',
    region: typeof entry.region === 'string' ? entry.region.slice(0, 200) : '待核查区域',
    rationale: typeof entry.rationale === 'string' ? entry.rationale.slice(0, 1200) : '需要局部核查',
    locations: normalizeIssueLocations(entry.locations, ['hero', 'front', 'left', 'right', 'back', 'detail', 'focus']),
  }))
}

export function ensureInspectionTargets(value: unknown, visual?: string): InspectionTarget[] {
  const targets = normalizeInspectionTargets(value)
  if (visual === 'character' && !targets.some((target) => target.kind === 'face')) {
    targets.splice(3)
    targets.push({ id: `inspection-${targets.length + 1}`, kind: 'face', applicability: 'unobservable', region: '面部（未完成适用性确认）', rationale: '首轮没有说明可见面部的定位或无面部设计的适用性，不能据此判定通过。', locations: [] })
  }
  if (!targets.length) targets.push({ id: 'inspection-1', kind: 'other', applicability: 'unobservable', region: '关键结构（未可靠定位）', rationale: '首轮没有提供该模型关键语义部位的核查区域；不猜测位置。', locations: [] })
  if (targets.every((target) => target.applicability === 'not_applicable')) {
    targets.splice(3)
    targets.push({ id: `inspection-${targets.length + 1}`, kind: 'other', applicability: 'unobservable', region: '其他关键结构（未可靠定位）', rationale: '无面部或局部不适用设计不免除模型其他关键部位的核查。', locations: [] })
  }
  return targets
}

export function inspectionTargetToIssue(target: InspectionTarget): GalleryIssueEvidence {
  return {
    category: 'design_intent_uncertain', region: target.region, rationale: target.rationale,
    severity: 0, affectedArea: 0, readabilityLoss: 0, multiviewPersistence: 0, semanticDamage: false,
    designIntentAmbiguity: 1, evidenceViews: target.locations.map((location) => location.view), locations: target.locations,
  }
}

export function validateLocalFindings(value: unknown, targets: LocalInspectionEvidence[], issues: GalleryIssueEvidence[]): InspectionFinding[] {
  if (!Array.isArray(value) || value.length !== targets.length) throw new Error('局部复核未覆盖全部已提交区域')
  const seen = new Set<string>()
  return value.map((entry) => {
    const target = targets.find((item) => item.id === entry?.id)
    if (!target || seen.has(entry.id) || !['confirmed', 'not_confirmed', 'uncertain'].includes(entry.result)) throw new Error('局部复核区域或状态不匹配')
    seen.add(entry.id)
    for (const key of ['textureObservation', 'geometryObservation', 'correspondenceObservation', 'rationale']) {
      if (typeof entry[key] !== 'string' || !entry[key].trim()) throw new Error('缺少贴图与几何对照说明')
    }
    if (!Number.isInteger(entry.issueIndex) || entry.issueIndex < -1 || entry.issueIndex >= issues.length) throw new Error('局部复核问题索引无效')
    if (entry.result === 'confirmed' && (entry.issueIndex < 0 || issues[entry.issueIndex].category === 'design_intent_uncertain')) throw new Error('已确认缺陷没有对应的具体问题')
    const selected = entry.evidenceSet === 'adjusted' ? target.alternateScreenshot : target.screenshot
    if (entry.evidenceSet === 'adjusted' && selected?.status !== 'ready') throw new Error('所选调整机位并不存在')
    if (entry.comparison && (!['geometry', 'baseColor', 'normalOnly', 'withoutNormal'].includes(entry.comparison) || !selected?.[entry.comparison as NonNullable<InspectionFinding['comparison']>])) throw new Error('所选对照通道不存在')
    const bounds = entry.result === 'confirmed' && Array.isArray(entry.defectBounds) ? normalizeIssueLocations([{ ...entry.defectBounds[0], view: 'front' }], ['front'])[0] : undefined
    const defectBounds = bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : undefined
    const defectLocation = entry.evidenceSet !== 'adjusted' && entry.result === 'confirmed' && selected && defectBounds
      ? defectLocationFromCrop(defectBounds, selected) : undefined
    const cameraAdjustment = normalizeCameraAdjustment(entry.cameraAdjustment?.[0])
    const hypotheses = target.features ? target.initialFinding?.hypotheses : entry.hypotheses === undefined ? undefined : validateHypotheses(entry.hypotheses, target)
    if (!target.features && hypotheses && cameraAdjustment && !hypotheses.some((item) => item.test === 'view_change')) throw new Error('调整机位必须回答一个具体的视角疑点')
    const visibility = ['sufficient', 'partial', 'unobservable'].includes(entry.visibility) ? entry.visibility as InspectionFinding['visibility'] : undefined
    const result = entry.result === 'not_confirmed' && visibility && visibility !== 'sufficient' ? 'uncertain' : entry.result
    const featurePlans = hypotheses ? target.features ? [] : hypothesisFeaturePlans(hypotheses, target.id) : target.independentObservations?.length
      ? target.features ? [] : observationFeaturePlans(target.independentObservations, target.id)
      : normalizeFeaturePlans(entry.featurePlans, target.id).slice(0, target.kind === 'face' ? 3 : 1)
    if (!target.features && hypotheses) {
      const uncovered = (target.independentObservations ?? []).map((record) => ({ ...record, observations: record.observations.filter((item) => isVisibleConcern(item) && !featurePlans.some((plan) => plan.observationIds?.includes(item.id))) }))
      const fallback = observationFeaturePlans(uncovered, target.id, Math.max(0, 4 - featurePlans.length))
      featurePlans.push(...fallback.map((plan, index) => ({ ...plan, id: `${target.id}-observation-feature-${index + 1}` })))
    }
    const boundaryChecks = target.features ? validateBoundaryChecks(entry.boundaryChecks, target.features, issues) : []
    const observationResolutions = target.features ? validateObservationResolutions(entry.observationResolutions, target, issues) : []
    const hypothesisResults = target.features && hypotheses ? validateHypothesisResults(entry.hypothesisResults, target, observationResolutions) : []
    if (target.features && target.independentObservations?.length) {
      if (result === 'confirmed' && !observationResolutions.some((resolution) => resolution.result === 'confirmed' && resolution.issueIndex === entry.issueIndex)) throw new Error('区域确认问题没有对应的独立观察核对')
      for (const check of boundaryChecks.filter((item) => item.result === 'confirmed')) {
        const feature = target.features.find((item) => item.id === check.featureId)
        if (!observationResolutions.some((resolution) => resolution.result === 'confirmed' && resolution.issueIndex === check.issueIndex && feature?.observationIds?.includes(resolution.observationId))) throw new Error('特征确认问题与该部位的独立观察不一致')
      }
    }
    if (result === 'not_confirmed' && (boundaryChecks.some((check) => check.result === 'confirmed') || observationResolutions.some((check) => check.result === 'confirmed'))) throw new Error('区域结论与已确认的具体部位矛盾')
    return { id: entry.id, result, textureObservation: entry.textureObservation, geometryObservation: entry.geometryObservation, correspondenceObservation: entry.correspondenceObservation, rationale: entry.rationale, issueIndex: result === 'confirmed' ? entry.issueIndex : -1, summary: typeof entry.summary === 'string' ? entry.summary.trim().slice(0, 240) : undefined, defectLocation, defectBounds, visibility, visibleFeatures: Array.isArray(entry.visibleFeatures) ? entry.visibleFeatures.slice(0, 8) : [], missingFeatures: Array.isArray(entry.missingFeatures) ? entry.missingFeatures.slice(0, 8) : [], evidenceSet: entry.evidenceSet ?? 'original', comparison: entry.comparison ?? 'geometry', cameraAdjustment, featurePlans, boundaryChecks, observationResolutions, hypotheses, hypothesisResults }
  })
}

export function keepUnfinishedReviewSafe(evaluation: GalleryEvaluation, review: LocalReview): GalleryEvaluation {
  const concerns = review.targets.flatMap((target) => pendingVisibleObservations(target.independentObservations ?? [], target.finding?.observationResolutions))
  if (concerns.length && evaluation.eligibilityDecision !== 'REJECT' && evaluation.eligibilityDecision !== 'INVALID') {
    return { ...evaluation, localReview: review, eligibilityDecision: 'REVIEW', gate: 'GALLERY_REVIEW', score: Math.min(evaluation.score, 0.69), retentionProbability: Math.min(evaluation.retentionProbability, 0.69), grade: 'C' }
  }
  if (review.targets.some((target) => target.visibilityReview && target.visibilityReview.status !== 'sufficient') && evaluation.eligibilityDecision !== 'REJECT' && evaluation.eligibilityDecision !== 'INVALID') {
    return { ...evaluation, localReview: review, eligibilityDecision: 'REVIEW', gate: 'GALLERY_REVIEW', score: Math.min(evaluation.score, 0.69), retentionProbability: Math.min(evaluation.retentionProbability, 0.69), grade: 'C' }
  }
  if (review.targets.some((target) => target.finding?.hypothesisResults?.some((result) => result.result === 'unresolved')) && evaluation.eligibilityDecision !== 'REJECT' && evaluation.eligibilityDecision !== 'INVALID') {
    return { ...evaluation, localReview: review, eligibilityDecision: 'REVIEW', gate: 'GALLERY_REVIEW', score: Math.min(evaluation.score, 0.69), retentionProbability: Math.min(evaluation.retentionProbability, 0.69), grade: 'C' }
  }
  const unresolved = review.status === 'error' || review.status === 'partial' || review.targets.some((target) => target.finding?.result === 'uncertain' || target.finding?.cameraAdjustment || target.finding?.visibility === 'partial' || target.finding?.visibility === 'unobservable' || target.featureReviewComplete === false || target.finding?.boundaryChecks?.some((check) => check.result === 'uncertain') || target.finding?.observationResolutions?.some((check) => check.result === 'unresolved') || (target.independentObservations?.length && target.finding?.observationResolutions?.length !== observationsToResolve(target.independentObservations).length) || target.features?.some((feature) => feature.screenshot?.status !== 'ready'))
  if (!unresolved || evaluation.eligibilityDecision === 'REJECT' || evaluation.eligibilityDecision === 'INVALID') return { ...evaluation, localReview: review }
  return {
    ...evaluation, localReview: review, eligibilityDecision: 'REVIEW', gate: 'GALLERY_REVIEW',
    score: Math.min(evaluation.score, 0.69), retentionProbability: Math.min(evaluation.retentionProbability, 0.69), grade: 'C',
  }
}

export function normalizeCameraAdjustment(value: unknown): CameraAdjustment | undefined {
  if (!value || typeof value !== 'object') return undefined
  const entry = value as Record<string, unknown>
  const bounds = { yaw: [-60, 60], pitch: [-45, 45], focusX: [0, 1], focusY: [0, 1], zoom: [0.6, 1.3] }
  for (const [key, [minimum, maximum]] of Object.entries(bounds)) {
    if (typeof entry[key] !== 'number' || !Number.isFinite(entry[key]) || entry[key] < minimum || entry[key] > maximum) return undefined
  }
  if (typeof entry.reason !== 'string' || !entry.reason.trim()) return undefined
  return { yaw: entry.yaw as number, pitch: entry.pitch as number, focusX: entry.focusX as number, focusY: entry.focusY as number, zoom: entry.zoom as number, reason: entry.reason.slice(0, 400) }
}

export const criticalInspectionInstructions = [
  'Return at least one inspectionTarget independently of issues for EVERY model, even when the provisional result is PASS. Select semantically important/risk-prone regions appropriate to the ACTUAL object: visible facial features or hand/accessory junctions in characters; lights/wheels/body joints or markings in vehicles; seams/joints/functional details in hard-surface objects; anatomy/contact regions in organic objects; salient features/material boundaries in props. Never use a model id, fixed image coordinates or an assumed upright humanoid layout to select targets.',
  'For character models include a face applicability assessment as a target. applicability=visible means a visible facial region can be inspected: localize visible facial features tightly (forehead/brows through chin, with little neighboring hair/neck context) in the clearest MODEL view. Prefer a second face target in another view if it reveals additional features. applicability=not_applicable is allowed ONLY for an actual intentional faceless design, fully enclosed helmet, or a model with no facial features by design; state observable reasons and locations=[] and inspect another meaningful region instead. Occlusion, tiny projected face, failed localization, or uncertain design is unobservable, not not_applicable. An unobservable target must explicitly explain the evidence gap, with locations=[] if reliable localization is impossible. Do not invent coordinates.',
  'Prioritize other concrete unresolved concerns (holes, texture seams, projection misalignment) as additional targets, max four total. An inspection target is NOT a confirmed defect, does not by itself reduce scores, and must not be inserted into issues just to obtain a crop. The application will supply high-resolution textured and exact-camera geometry crops for a second assessment.',
  'Recognizing a face is not evidence of correct facial texture registration. Inspect eye/brow contours, nose/nostril highlights, lip contours and mouth seam against visible geometric relief. Check for double eyes/lips, pasted shadows, stretched features and texture displaced onto adjacent surfaces. Hair can explain hidden areas, but cannot excuse an incorrectly projected visible eye or mouth. Do not equate deliberate face paint, stylized flat geometry, baked shading or source-view perspective with UV defects. If whole-body pixels cannot establish correspondence, defer judgment to local inspection, not automatic PASS or invented REJECT.',
  'For several characters or repeated salient structures, inspect each distinct visible face/critical feature before using the four-target budget on duplicate crops of one face. Frame the actual semantic part, not the whole head/hair or upper body. Selection must generalize across subjects and poses.',
].join('\n')

export const localReviewInstructions = [
  'For a confirmed finding, summary must be ONE short Chinese sentence (prefer <=60 characters) stating the exact part and observable defect. Select evidenceSet=original or adjusted ONLY from supplied image sets. defectBounds must tightly bound the actual defect in the selected TEXTURED LOCAL CROP, normalized to that crop, x/y top-left and width/height size. Include both mismatched contours for registration defects and a little context. Return [] when precise localization is unreliable or the finding is not confirmed. The application preserves that actual camera and re-renders a tighter crop. An adjusted image has no reliable original whole-view box: linked issue locations must be [] in that case; do not pretend it is FRONT.',
  'This is LOCAL VERIFICATION: independently inspect high-resolution images and primary design reference. The previous assessment is provisional, not a conclusion to defend. Do not generate new inspection targets; return the existing targets unchanged. Each target can have ORIGINAL and ADJUSTED sets. Within each set cameras and framing match exactly. detail=authored material under inspection lighting; baseColor=unlit color only; geometry=gray mesh with neither color nor normal/bump textures; withoutNormal=authored material with normal/bump removed; normalOnly=gray surface with original normal/bump textures and no specular. Only normal-bearing assets have the last two channels. Choose comparison from a channel actually supplied.',
  'FIRST assess visibility of the critical features at this pose. List visibleFeatures and missingFeatures, with visibility sufficient/partial/unobservable. Sufficient means the features needed to verify the concern are exposed at usable resolution; recognizing the subject is insufficient. For faces separately check eye/lower-eyelid boundary, nose and mouth; for other objects use their actual functional/semantic boundaries. Occlusion alone is not a defect. Wrong crop, hidden eye or extreme foreshortening is an evidence gap, never evidence of correctness.',
  'THEN compare exact boundaries at the same screen position across channels, not just whether both images look plausible. For painted versus relief features look for doubled contours, displaced boundaries, wrong-surface color and broken transitions. In low-poly assets normal maps may supply the intended relief: missing sculpted detail in raw geometry is NOT a defect. Compare normalOnly against geometry and detail against withoutNormal to isolate what normal mapping introduces. Check whether supplied relief agrees with painted eye/socket/nose/lip or analogous part placement and whether it introduces malformed, duplicated or incoherent relief. A normal-on/off difference alone is expected, not proof of damage. Ordinary baked shadows, stylization and flat painted features are valid; do not demand physical sculpting absent from intended design. Attribute a normal-map failure only when the added relief itself is observably faulty; otherwise describe observed misregistration without claiming a proven root cause.',
  'If exposure/angle prevents a reliable boundary comparison, request at most ONE cameraAdjustment (or [] when unnecessary): focusX/focusY is a reliably visible surface point on the intended part in the ORIGINAL detail crop; yaw is camera movement towards image-right (positive) or image-left (negative), pitch above (positive) or below (negative); angles in degrees. For a bowed or fringe-occluded face consider moving below and toward the visible side according to the actual pose. zoom scales the original local framing; less than 1 is tighter. State the reason and feature to expose. Raycast anchors this request to real 3D geometry, with obstruction checks; it may fail or still be occluded. Do not claim a requested view exists until supplied. Use uncertain for unresolved judgment, not a fabricated defect. No manual coordinates or model-specific presets exist.',
  'For EVERY supplied target return one localFinding with matching id. Record textureObservation, geometryObservation, correspondenceObservation, rationale in Chinese. result=confirmed only with observable evidence of a generation defect; not_confirmed when the suspected defect is not supported in the visible crop (not a guarantee about hidden regions); uncertain for wrong crops, occlusion, ambiguous low-detail geometry or insufficient evidence. For facial alignment identify the actual visible eye/socket, nose/nostril, mouth/lip relief and where the texture falls relative to it. Name which visible feature is mismatched; merely recognizable facial features do not prove correct registration.',
  'A smooth/stylized surface does not require sculpted eyes or lips; input art may intentionally paint features. Gray diagnostics remove color, AO and emissive maps while preserving material sidedness and independent alpha maps. Alpha embedded in a color map may differ after color removal; do not infer holes from this difference alone. The input reference explains design intent, but it is not pixel-aligned ground truth. A UV coordinate only maps pixels to triangles; UV coordinates by themselves do not know where an eye or mouth should be.',
  'Return a COMPLETE revised gallery evaluation. Keep unrelated previous observations and confirmed problems unless new evidence explicitly contradicts them; explain any withdrawal. Deduplicate one physical defect seen in multiple crops; do not count recognition loss, misalignment and projection damage as three independent defects for the same feature. A confirmed local defect must reference its zero-based index in final issues via issueIndex; otherwise use -1. Original-set linked issues use full-image coordinates supplied for that target, never local crop coordinates. Do not claim multiview corroboration from channels of the SAME view. Apply existing five dimensions and hard-failure rules to confirmed findings; no new score or penalty for crop count. Unresolved critical visibility stays REVIEW, not REJECT or PASS. On FINAL CAMERA VERIFICATION return cameraAdjustment=[] for every target: the single adjustment budget is exhausted. You may select the original view when clearer; preserve prior confirmed findings that remain supported.',
].join('\n')
