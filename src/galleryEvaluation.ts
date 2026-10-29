import type { ModelInspection } from './modelAnalysis.ts'

import type { ReferenceAssessment } from './referencePolicy.ts'
import type { IssueLocation, IssueScreenshot } from './issueEvidence.ts'
import type { InspectionTarget, LocalReview } from './localInspection.ts'
import type { AutonomousReview } from './autonomousReview.ts'

export type GalleryVisualType = 'hard-surface' | 'character' | 'organic' | 'vehicle' | 'prop'
export type GalleryGate = 'GALLERY_FEATURED' | 'GALLERY_CANDIDATE' | 'GALLERY_REVIEW' | 'GALLERY_REJECT'
export type EligibilityDecision = 'PASS' | 'REVIEW' | 'REJECT' | 'INVALID'
export type IntegrityStatus = 'pass' | 'review' | 'fail'
export type IntegrityGateKey = 'mesh' | 'texture' | 'semantic' | 'multiview'
export type MaterialInformationLevel = 'rich_effective' | 'stylized_effective' | 'stylized_limited' | 'weak_monochrome' | 'missing_or_damaged'
export type AnimationCompatibility = 'pass' | 'warning' | 'fail' | 'not_applicable'
export type GalleryShowcaseProfile = 'standard_3d' | 'relief_or_front_facing' | 'uncertain'

export interface GalleryDimensionScore {
  key: string
  label: string
  weight: number
  value: number
}

export type GalleryMetricKey =
  | 'silhouetteFragmentRatio'
  | 'silhouetteBreakRatio'
  | 'screenOccupancyRatio'
  | 'selfIntersectionRatio'
  | 'floatingComponentRatio'
  | 'openBoundaryRatio'
  | 'blackPixelRatio'
  | 'normalFlipRatio'
  | 'facetingRatio'
  | 'textureSharpness'
  | 'textureStretchRatio'
  | 'backFrontDetailRatio'
  | 'viewComponentVariance'

export interface GalleryEvaluationInput {
  prompt: string
  visual: GalleryVisualType
  fileName?: string
  inspection: ModelInspection
}

export const galleryIssueCategories = [
  'component_missing',
  'component_disconnected',
  'component_floating',
  'component_intersection',
  'shape_deformation',
  'proportion_failure',
  'surface_breakage',
  'surface_faceting',
  'normal_shading_failure',
  'texture_missing',
  'texture_projection_damage',
  'texture_misalignment',
  'texture_stretch',
  'texture_blur',
  'texture_seam',
  'texture_placeholder',
  'material_discontinuity',
  'view_inconsistency',
  'backside_incomplete',
  'component_visibility_instability',
  'detail_coverage_imbalance',
  'feature_unreadable',
  'feature_malformed',
  'identity_loss',
  'design_intent_uncertain',
] as const

export type GalleryIssueCategory = typeof galleryIssueCategories[number]

export interface GalleryIssueEvidence {
  locations?: IssueLocation[]
  screenshot?: IssueScreenshot
  category: GalleryIssueCategory
  primaryDimension?: 'contour' | 'shape' | 'surface' | 'material' | 'multiview'
  region: string
  severity: number
  affectedArea: number
  readabilityLoss: number
  multiviewPersistence: number
  semanticDamage: boolean
  designIntentAmbiguity: number
  floatingIntent?: 'intentional_design' | 'detached_defect' | 'uncertain'
  expectedConnection?: 'should_connect' | 'should_float' | 'unknown'
  evidenceViews: string[]
  rationale: string
}

export interface MaterialEvidence {
  level: MaterialInformationLevel
  semanticSeparation: number
  surfaceInformation: number
  styleIntent: number
  textureContribution: number
  rationale: string
}

export function isEffectivelyStylizedMaterial(evidence: MaterialEvidence) {
  return (evidence.level === 'stylized_effective' || evidence.level === 'stylized_limited')
    && evidence.styleIntent >= 0.65
    && evidence.semanticSeparation >= 0.65
    && (evidence.surfaceInformation >= 0.55 || evidence.textureContribution >= 0.45)
}

export interface TextureEffectivenessEvidence {
  applicable: boolean
  alignmentAccuracy: number
  keyRegionClarity: number
  detailSpecificity: number
  ambiguousDetailCoverage: number
  structureCorrespondence: number
  semanticDamage: boolean
  keyRegions: string[]
  rationale: string
}

export interface IntegrityGateResult {
  status: IntegrityStatus
  confidence: number
  reasons: string[]
}

export type IntegrityGateResults = Record<IntegrityGateKey, IntegrityGateResult>

export interface GalleryEvaluation {
  /** Local source-data diagnostics; not a visual AI judgment and never a score boost. */
  skinWeightAudit?: import('./skinWeightAudit.ts').SkinWeightAudit
  rig?: import('./skinWeightAudit.ts').RigInfo
  materialResources?: import('./materialResourceAudit.ts').MaterialResourceAudit
  observationBudget?: import('./observationBudget.ts').ObservationBudget
  policyDecision?: import('./assessmentPolicy.ts').PolicyDecision
  autonomousReview?: AutonomousReview
  inspectionTargets?: InspectionTarget[]
  localReview?: LocalReview
  supplementalEvidence?: Array<{ region: string; rationale: string; screenshot: IssueScreenshot }>
  rulesVersion?: string
  evidenceFingerprint?: string
  referenceAssessment?: ReferenceAssessment
  referenceImage?: { status: 'available' | 'unavailable' | 'error'; reason: string; file?: string; digest?: string }
  /** Model-estimated retention score; not a statistically calibrated probability. */
  score: number
  retentionProbability: number
  visualScore: number
  decisionConfidence: number
  eligibilityDecision: EligibilityDecision
  integrityGates: IntegrityGateResults
  rejectionReasons: string[]
  appealScore: number
  grade: 'S' | 'A' | 'B' | 'C' | 'Fail'
  gate: GalleryGate
  hasTexture: boolean
  materialEvidence: MaterialEvidence
  textureEffectiveness?: TextureEffectivenessEvidence
  dimensions: GalleryDimensionScore[]
  issueTags: string[]
  issues: GalleryIssueEvidence[]
  issueSummary: string
  animationCompatibility: AnimationCompatibility
  animationNote: string
  showcaseProfile?: GalleryShowcaseProfile
  judgeNotes?: string[]
  metrics?: Partial<Record<GalleryMetricKey, number>>
}

export const galleryHardRejectIssueTags = [
  'render_failure_reject',
  'body_missing_reject',
  'severe_shape_damage_reject',
  'black_surface_reject',
  'multiview_inconsistency_reject',
  'key_region_texture_damage_reject',
  'face_blur_reject',
  'front_large_blur_reject',
  'missing_texture_regions_reject',
  'normal_shading_error_reject',
  'gallery_material_expression_reject',
  'floating_component_reject',
] as const

export function isHardRejectIssueTag(tag: string) {
  return (galleryHardRejectIssueTags as readonly string[]).includes(tag)
}

export const galleryDimensions = [
  { key: 'contour', label: '轮廓', weight: 18, description: '结合输入图理解目标外形，检查轮廓完整性与异常碎片，不因透视差异扣分。' },
  { key: 'shape', label: '形体', weight: 24, description: '结合设计判断部件、比例与连接；区分有意夸张或悬浮和真实生成缺陷。' },
  { key: 'surface', label: '表面', weight: 17, description: '检查几何连续性、法线与明暗稳定性，不把低多边形风格或纹理简单当作表面损坏。' },
  { key: 'material', label: '材质', weight: 25, description: '判断设计所需颜色、边界和材质信息是否正确实现，不要求额外的写实纹理。' },
  { key: 'multiview', label: '完整度', weight: 16, description: '检查模型自身的多视角完整性与一致性；不由单张输入图推断看不到的背面。' },
]

const issueLabels: Record<string, string> = {
  render_failure_reject: '无法正常渲染，直接淘汰',
  body_missing_reject: '主体大面积缺失，直接淘汰',
  severe_shape_damage_reject: '严重穿插/破洞，直接淘汰',
  black_surface_reject: '大面积黑面，直接淘汰',
  multiview_inconsistency_reject: '多视角结构明显不一致，直接淘汰',
  no_mesh: '无可渲染 Mesh',
  no_texture: '缺少贴图',
  silhouette_fragment_review: '轮廓碎片需复核',
  silhouette_break_review: '轮廓断裂需复核',
  thin_structure_review: '极细结构需复核',
  framing_review: '构图入镜需复核',
  shape_intersection_review: '部件穿插需复核',
  floating_component_review: '漂浮组件需复核',
  hole_or_open_boundary_review: '疑似破洞/开放边界需复核',
  surface_faceting_review: '表面面片化需复核',
  texture_blur_review: '纹理清晰度需复核',
  texture_stretch_review: '纹理拉伸需复核',
  texture_seam_review: '纹理接缝需复核',
  back_detail_drop_review: '背面细节衰减需复核',
  complex_attachment_review: '复杂附属结构需复核',
  texture_alignment_review: '贴图对齐需复核',
  texture_projection_damage_review: '投射贴图损伤需复核',
  key_region_texture_damage_review: '重点区域贴图局部损伤，需复核',
  key_region_texture_damage_reject: '重点区域贴图损伤，直接淘汰',
  multiview_consistency_review: '多视角一致性需复核',
  low_gallery_appeal: '展示吸引力偏弱',
  animation_binding_review: '骨骼适配需复核',
  face_blur_reject: '脸部五官模糊，直接淘汰',
  front_large_blur_reject: '正面大面积模糊，直接淘汰',
  missing_texture_regions_reject: '关键区域贴图缺失，直接淘汰',
  normal_shading_error_reject: '法线/着色异常，直接淘汰',
}

function clampScore(value: number) {
  return Math.max(0, Math.min(1, value))
}

function estimateRetentionProbability(visualScore: number, appealScore: number, textured: boolean, issues: GalleryIssueEvidence[]) {
  const strongestSeverity = issues.reduce((max, issue) => Math.max(max, issue.severity), 0)
  const semanticPenalty = issues.some((issue) => issue.semanticDamage) ? 0.22 : 0
  const defectPenalty = strongestSeverity * 0.16
  const texturePenalty = textured ? 0 : 0.2
  return clampScore(visualScore * 0.52 + appealScore * 0.48 - semanticPenalty - defectPenalty - texturePenalty)
}

function issueImpact(issue: GalleryIssueEvidence) {
  return issue.severity * (issue.affectedArea * 0.45 + issue.multiviewPersistence * 0.35 + issue.readabilityLoss * 0.2)
}

function makeGate(status: IntegrityStatus, confidence: number, reasons: string[]): IntegrityGateResult {
  return { status, confidence: clampScore(confidence), reasons }
}

export function evaluateIntegrityGates(input: { meshOk: boolean; textured: boolean; materialEvidence: MaterialEvidence; issueTags: string[]; issues: GalleryIssueEvidence[]; decisionConfidence: number }): IntegrityGateResults {
  const { issues, issueTags } = input
  if (!input.meshOk || issueTags.includes('no_mesh') || issueTags.includes('render_failure_reject')) {
    const invalid = makeGate('fail', 1, ['无可渲染 Mesh 或标准化渲染失败'])
    return { mesh: invalid, texture: makeGate('review', 0, ['无法检查贴图']), semantic: makeGate('review', 0, ['无法检查语义结构']), multiview: makeGate('review', 0, ['无法检查多视角']) }
  }

  const structuralCategories = new Set<GalleryIssueCategory>(['component_missing', 'component_disconnected', 'component_floating', 'component_intersection', 'shape_deformation', 'proportion_failure', 'surface_breakage', 'surface_faceting', 'normal_shading_failure'])
  const textureCategories = new Set<GalleryIssueCategory>(['texture_missing', 'texture_projection_damage', 'texture_misalignment', 'texture_stretch', 'texture_blur', 'texture_seam', 'texture_placeholder', 'material_discontinuity'])
  const multiviewCategories = new Set<GalleryIssueCategory>(['view_inconsistency', 'backside_incomplete', 'component_visibility_instability', 'detail_coverage_imbalance'])
  const semanticCategories = new Set<GalleryIssueCategory>(['feature_unreadable', 'feature_malformed', 'identity_loss'])
  const structural = issues.filter((issue) => structuralCategories.has(issue.category) && !(
    issue.category === 'component_floating'
    && (issue.floatingIntent === 'intentional_design' || issue.expectedConnection === 'should_float')
  ))
  const texture = issues.filter((issue) => textureCategories.has(issue.category))
  const multiview = issues.filter((issue) => multiviewCategories.has(issue.category))
  const semantic = issues.filter((issue) => issue.semanticDamage || semanticCategories.has(issue.category))
  const structuralBurden = structural.reduce((sum, issue) => sum + issueImpact(issue), 0)
  const textureBurden = texture.reduce((sum, issue) => sum + issueImpact(issue), 0)
  const ambiguousStructural = structural.some((issue) => issue.designIntentAmbiguity >= 0.5)
  const definiteStructural = structural.filter((issue) => issue.designIntentAmbiguity < 0.5)
  const severeStructural = definiteStructural.some((issue) => issue.severity >= 0.75 && (issue.affectedArea >= 0.2 || issue.multiviewPersistence >= 0.55))
    || (definiteStructural.length >= 2 && structuralBurden >= 0.48)
  const textureResourceAbsence = !input.textured && input.materialEvidence.level === 'missing_or_damaged'
  const limitedMaterialExpression = input.materialEvidence.level === 'weak_monochrome' || textureResourceAbsence
  const severeTexture = (input.textured && input.materialEvidence.level === 'missing_or_damaged')
    || issueTags.includes('gallery_material_expression_reject')
    || issueTags.includes('missing_texture_regions_reject')
    || texture.some((issue) => issue.severity >= 0.72 && (issue.affectedArea >= 0.2 || issue.multiviewPersistence >= 0.6))
    || (texture.length >= 2 && textureBurden >= 0.38 && texture.reduce((sum, issue) => sum + issue.multiviewPersistence, 0) / texture.length >= 0.6)
  const severeSemantic = semantic.some((issue) => issue.designIntentAmbiguity < 0.5 && issue.severity >= 0.68 && (issue.readabilityLoss >= 0.45 || issue.affectedArea >= 0.25 || issue.multiviewPersistence >= 0.55))
  const severeMultiview = issueTags.includes('multiview_inconsistency_reject')
    || multiview.some((issue) => issue.category === 'view_inconsistency' && issue.severity >= 0.72 && issue.multiviewPersistence >= 0.55)

  const meshGate = severeStructural
    ? makeGate('fail', input.decisionConfidence, ['主体结构、连接或表面几何存在不可补偿的展示失败'])
    : ambiguousStructural ? makeGate('review', input.decisionConfidence, ['疑似结构缺失或异常，但可能属于原始设计，需要参考图确认'])
      : structural.some((issue) => issue.severity >= 0.5) ? makeGate('review', input.decisionConfidence, ['存在中度结构问题，证据尚不足以判定展示失败'])
        : makeGate('pass', input.decisionConfidence, [])
  const textureGate = severeTexture
    ? makeGate('fail', input.decisionConfidence, ['贴图缺失、占位、错位或损坏已破坏关键特征与连续展示效果'])
    : limitedMaterialExpression ? makeGate('review', input.decisionConfidence, [textureResourceAbsence ? '模型没有贴图资源，不允许直接通过；结构和语义优质时可进入人工审核' : '模型采用低信息量单色材质，不允许直接通过；设计明确且其他方面优质时可进入人工审核'])
      : texture.some((issue) => issue.severity >= 0.45) ? makeGate('review', input.decisionConfidence, ['存在局部贴图问题，但尚未达到完整性失败'])
        : makeGate('pass', input.decisionConfidence, [])
  const semanticGate = severeSemantic
    ? makeGate('fail', input.decisionConfidence, ['关键部件或识别特征发生明确语义损伤'])
    : semantic.some((issue) => issue.designIntentAmbiguity >= 0.5) ? makeGate('review', input.decisionConfidence, ['异常可能属于原始设计，需要输入参考图确认'])
      : makeGate('pass', input.decisionConfidence, [])
  const multiviewGate = severeMultiview
    ? makeGate('fail', input.decisionConfidence, ['模型在不同视角下出现不可补偿的不一致或完成度崩坏'])
    : multiview.some((issue) => issue.severity >= 0.5) ? makeGate('review', input.decisionConfidence, ['问题跨多个视角持续出现，需要复核'])
      : makeGate('pass', input.decisionConfidence, [])
  return { mesh: meshGate, texture: textureGate, semantic: semanticGate, multiview: multiviewGate }
}

export function decideEligibility(input: { meshOk: boolean; integrityGates: IntegrityGateResults; retentionProbability: number; decisionConfidence: number }) {
  if (!input.meshOk) return 'INVALID' as const
  if (Object.values(input.integrityGates).some((gate) => gate.status === 'fail')) return 'REJECT' as const
  if (Object.values(input.integrityGates).some((gate) => gate.status === 'review') || input.decisionConfidence < 0.65) return 'REVIEW' as const
  if (input.retentionProbability < 0.55) return 'REJECT' as const
  if (input.retentionProbability < 0.7) return 'REVIEW' as const
  return 'PASS' as const
}

export function gateForDecision(decision: EligibilityDecision, retentionProbability: number): GalleryGate {
  if (decision === 'INVALID' || decision === 'REJECT') return 'GALLERY_REJECT'
  if (decision === 'REVIEW') return 'GALLERY_REVIEW'
  return retentionProbability >= 0.87 ? 'GALLERY_FEATURED' : 'GALLERY_CANDIDATE'
}

function applyShortfallPenalty(score: number, dimensions: GalleryDimensionScore[]) {
  const weakest = Math.min(...dimensions.map((dimension) => dimension.value))
  return clampScore(score - Math.max(0, 0.6 - weakest) * 0.5)
}

function scoreCapForIssues(issueTags: string[]) {
  if (issueTags.includes('render_failure_reject') || issueTags.includes('no_mesh')) return 0
  if (issueTags.includes('body_missing_reject')) return 0.3
  if (issueTags.includes('severe_shape_damage_reject')) return 0.5
  if (issueTags.includes('black_surface_reject') || issueTags.includes('normal_shading_error_reject')) return 0.5
  if (issueTags.includes('multiview_inconsistency_reject')) return 0.6
  if (issueTags.includes('key_region_texture_damage_reject')) return 0
  if (issueTags.includes('missing_texture_regions_reject')) return 0.6
  if (issueTags.includes('face_blur_reject') || issueTags.includes('front_large_blur_reject')) return 0.6
  if (issueTags.includes('no_texture')) return 0.49
  return 1
}

function calculateAppealScore(dimensions: GalleryDimensionScore[], issueTags: string[], textured: boolean) {
  const dimensionScore = dimensions.reduce((sum, dimension) => {
    const weights: Record<string, number> = {
      contour: 0.2,
      shape: 0.24,
      surface: 0.2,
      material: 0.18,
      multiview: 0.18,
    }
    return sum + dimension.value * (weights[dimension.key] ?? 0)
  }, 0)
  const textureBonus = textured ? 0.06 : -0.1
  const issuePenalty =
    (issueTags.includes('key_region_texture_damage_review') ? 0.08 : 0) +
    (issueTags.includes('texture_projection_damage_review') ? 0.04 : 0) +
    (issueTags.includes('texture_blur_review') ? 0.04 : 0) +
    (issueTags.includes('texture_stretch_review') ? 0.04 : 0) +
    (issueTags.includes('texture_seam_review') ? 0.03 : 0) +
    (issueTags.includes('surface_faceting_review') ? 0.04 : 0) +
    (issueTags.includes('shape_intersection_review') ? 0.04 : 0) +
    (issueTags.includes('floating_component_review') ? 0.04 : 0) +
    (issueTags.includes('hole_or_open_boundary_review') ? 0.04 : 0) +
    (issueTags.includes('silhouette_fragment_review') ? 0.05 : 0) +
    (issueTags.includes('silhouette_break_review') ? 0.05 : 0) +
    (issueTags.includes('back_detail_drop_review') ? 0.03 : 0) +
    (issueTags.includes('key_region_texture_damage_reject') ? 0.38 : 0) +
    (issueTags.includes('face_blur_reject') ? 0.42 : 0) +
    (issueTags.includes('front_large_blur_reject') ? 0.28 : 0) +
    (issueTags.includes('missing_texture_regions_reject') ? 0.22 : 0) +
    (issueTags.includes('normal_shading_error_reject') ? 0.18 : 0) +
    (issueTags.includes('black_surface_reject') ? 0.16 : 0) +
    (issueTags.includes('no_texture') ? 0.1 : 0)
  return clampScore(dimensionScore * 0.88 + textureBonus - issuePenalty)
}

function hasTexture(inspection: ModelInspection) {
  return !inspection.textureSummary.startsWith('0张')
}

function matchesAny(text: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(text))
}

function inferAnimation(input: GalleryEvaluationInput): [AnimationCompatibility, string] {
  const { inspection, visual } = input
  if (!inspection.boneCount && !inspection.animationCount) return ['not_applicable', '无骨骼/动画，不参与动画适配评分']
  if (visual !== 'character' && visual !== 'organic') return ['warning', '非角色类模型存在骨骼或动画，需要确认预设是否适配']
  if (inspection.boneCount > 0 && inspection.animationCount === 0) return ['warning', '已有骨骼但无动画，需要检查绑定姿态和权重']
  return ['pass', '具备骨骼/动画，仍建议用站内预设动作复核权重污染']
}

export function evaluateGalleryCandidate(input: GalleryEvaluationInput): GalleryEvaluation {
  const text = `${input.prompt} ${input.fileName ?? ''}`.toLowerCase()
  const meshOk = input.inspection.meshCount > 0
  const textured = hasTexture(input.inspection)
  const complexAttachments = matchesAny(text, [/tail/, /wing/, /hair/, /rope/, /weapon/, /mecha/, /tracked/, /angel/, /creature/, /fox/, /orc/])
  const faceFocus = input.visual === 'character' || matchesAny(text, [/face/, /bust/, /portrait/, /anime/, /warrior/, /knight/])

  const issueTags: string[] = []
  if (!meshOk) issueTags.push('no_mesh')
  if (!textured) issueTags.push('no_texture')
  if (complexAttachments) issueTags.push('complex_attachment_review')
  if (faceFocus || textured) issueTags.push('texture_alignment_review')
  if (complexAttachments || input.visual === 'character') issueTags.push('multiview_consistency_review')

  const contour = meshOk ? 0.84 - (complexAttachments ? 0.04 : 0) : 0.08
  const shape = meshOk ? 0.82 - (complexAttachments ? 0.07 : 0) : 0.06
  const surface = meshOk ? 0.78 - (complexAttachments ? 0.03 : 0) : 0.06
  const material = textured ? 0.82 : 0.42
  const multiview = meshOk ? 0.8 - (complexAttachments ? 0.06 : 0) : 0.08

  const scores: Record<string, number> = {
    contour,
    shape,
    surface,
    material,
    multiview,
  }
  const dimensions = galleryDimensions.map((dimension) => ({
    key: dimension.key,
    label: dimension.label,
    weight: dimension.weight,
    value: clampScore(scores[dimension.key]),
  }))
  const baseScore = applyShortfallPenalty(dimensions.reduce((sum, dimension) => sum + dimension.value * dimension.weight, 0) / 100, dimensions)

  const [animationCompatibility, animationNote] = inferAnimation(input)
  if (animationCompatibility === 'warning' || animationCompatibility === 'fail') issueTags.push('animation_binding_review')
  if (baseScore < 0.67) issueTags.push('low_gallery_appeal')

  const uniqueIssues = [...new Set(issueTags)]
  const appealScore = calculateAppealScore(dimensions, uniqueIssues, textured)
  const visualScore = Math.min(baseScore, scoreCapForIssues(uniqueIssues))
  const issues: GalleryIssueEvidence[] = []
  const materialEvidence: MaterialEvidence = {
    level: textured ? 'rich_effective' : 'missing_or_damaged',
    semanticSeparation: textured ? 0.7 : 0,
    surfaceInformation: textured ? 0.7 : 0,
    styleIntent: textured ? 0.7 : 0,
    textureContribution: textured ? 0.7 : 0,
    rationale: textured ? '本地预评估仅确认 GLB 包含贴图资源' : '未发现贴图资源',
  }
  const rawRetentionProbability = estimateRetentionProbability(visualScore, appealScore, textured, issues)
  const decisionConfidence = meshOk ? 0.55 : 1
  const integrityGates = evaluateIntegrityGates({ meshOk, textured, materialEvidence, issueTags: uniqueIssues, issues, decisionConfidence })
  const provisionalDecision = decideEligibility({ meshOk, integrityGates, retentionProbability: rawRetentionProbability, decisionConfidence })
  const retentionProbability = provisionalDecision === 'INVALID' ? 0 : provisionalDecision === 'REJECT' ? Math.min(rawRetentionProbability, 0.29) : provisionalDecision === 'REVIEW' ? Math.min(rawRetentionProbability, 0.69) : rawRetentionProbability
  const eligibilityDecision = decideEligibility({ meshOk, integrityGates, retentionProbability, decisionConfidence })
  const rejectionReasons = Object.values(integrityGates).filter((gate) => gate.status === 'fail').flatMap((gate) => gate.reasons)
  const score = retentionProbability
  const grade = eligibilityDecision === 'INVALID' || eligibilityDecision === 'REJECT' ? 'Fail' : score >= 0.87 && textured ? 'S' : score >= 0.8 ? 'A' : score >= 0.7 ? 'B' : score >= 0.5 ? 'C' : 'Fail'
  const gate = gateForDecision(eligibilityDecision, retentionProbability)

  return {
    score,
    retentionProbability,
    visualScore,
    decisionConfidence,
    eligibilityDecision,
    integrityGates,
    rejectionReasons,
    appealScore,
    grade,
    gate,
    hasTexture: textured,
    materialEvidence,
    dimensions,
    issueTags: uniqueIssues,
    issues,
    issueSummary: uniqueIssues.length ? uniqueIssues.map((issue) => issueLabels[issue] ?? issue).join(' / ') : '无明显问题',
    animationCompatibility,
    animationNote,
  }
}


