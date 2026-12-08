import type { SkinWeightAudit } from './skinWeightAudit.ts'
import { skinDecisionFor, skinDowngradeReason } from './skinWeightPolicy.ts'
import { appealAdmission } from './admissionPolicy'
import { materialAdmission, type MaterialResourceAudit } from './materialResourceAudit'
import { classifyAsIs, asIsDecisionLabels } from './asIsClassification'
import { isEffectivelyStylizedMaterial, type GalleryEvaluation, type GalleryIssueEvidence, type EligibilityDecision } from './galleryEvaluation'

import { usesReferenceDesignRules, hasReferenceSupportedSimpleMaterial } from './referencePolicy'

export type PostScreeningDecision = Exclude<EligibilityDecision, 'INVALID'>
type TextureEffectivenessDecision = 'pass' | 'review' | 'reject' | 'not_applicable'

const criticalDimensions = ['shape', 'surface', 'material', 'multiview']
const issueCategoryLabels: Record<string, string> = {
  identity_loss: '\u8eab\u4efd\u7279\u5f81\u4e22\u5931', feature_malformed: '\u5173\u952e\u7279\u5f81\u53d8\u5f62', feature_unreadable: '\u5173\u952e\u7279\u5f81\u4e0d\u53ef\u8bfb',
  texture_projection_damage: '\u7eb9\u7406\u6295\u5c04\u635f\u574f', texture_misalignment: '\u7eb9\u7406\u4f4d\u7f6e\u9519\u4f4d', component_floating: '\u90e8\u4ef6\u6f02\u6d6e', component_disconnected: '\u90e8\u4ef6\u5206\u79bb', component_intersection: '\u90e8\u4ef6\u9519\u8bef\u7a7f\u63d2',
}

function isReliefProfile(evaluation: GalleryEvaluation, context?: string) {
  if (evaluation.showcaseProfile === 'relief_or_front_facing') return true
  return /relief|bas[ -]?relief|wall decor|wall decoration|ornamental sculpture|front facing|floral[\s_-]+cat[\s_-]+sculpture|sculpture[\s_-]+floral|floral sculpture/i.test(context ?? '')
}

function dimensionValues(evaluation: GalleryEvaluation) {
  return criticalDimensions.map((key) => evaluation.dimensions.find((dimension) => dimension.key === key)?.value ?? 0)
}

function isLegacyTexturePresenceConflict(evaluation: GalleryEvaluation, hasTextureResources: boolean) {
  return hasTextureResources && !evaluation.hasTexture
}

const highImpactAppearanceCategories = new Set([
  'identity_loss',
  'feature_malformed',
  'feature_unreadable',
  'texture_projection_damage',
  'texture_misalignment',
  'texture_blur',
  'texture_stretch',
  'material_discontinuity',
])

function isHighImpactAppearanceIssue(issue: GalleryIssueEvidence) {
  if (!highImpactAppearanceCategories.has(issue.category) || issue.designIntentAmbiguity >= 0.5) return false
  return (issue.semanticDamage && (issue.readabilityLoss >= 0.45 || issue.affectedArea >= 0.25 || issue.severity >= 0.55))
    || (issue.readabilityLoss >= 0.65 && issue.affectedArea >= 0.45 && issue.severity >= 0.45)
}

function hasIncompleteLocalReview(evaluation: GalleryEvaluation) {
  const review = evaluation.localReview
  if (!review) return false
  if (review.status === 'partial' || review.status === 'error') return true
  return review.targets.some((target) => target.applicability !== 'not_applicable' && (
    target.finding?.result === 'uncertain'
    || target.finding?.visibility === 'partial'
    || target.finding?.visibility === 'unobservable'
    || target.featureReviewComplete === false
    || target.finding?.boundaryChecks?.some((check) => check.result === 'uncertain')
    || target.finding?.hypothesisResults?.some((result) => result.result === 'unresolved')
    || target.finding?.observationResolutions?.some((resolution) => resolution.result === 'unresolved')
  ))
}

function hasUnresolvedAutonomousConcerns(evaluation: GalleryEvaluation) {
  return Boolean(evaluation.autonomousReview?.concerns?.length)
}

function textureEffectivenessDecision(evaluation: GalleryEvaluation): TextureEffectivenessDecision {
  const evidence = evaluation.textureEffectiveness
  if (!evidence || !evidence.applicable) return 'not_applicable'
  const severeWeaknessCount = [
    evidence.keyRegionClarity < 0.55,
    evidence.alignmentAccuracy < 0.6,
    evidence.detailSpecificity < 0.5,
    evidence.structureCorrespondence < 0.55,
  ].filter(Boolean).length
  if (
    evidence.semanticDamage
    || evidence.keyRegionClarity < 0.45
    || evidence.alignmentAccuracy < 0.5
    || evidence.ambiguousDetailCoverage > 0.6
    || severeWeaknessCount >= 2
  ) return 'reject'
  if (
    evidence.keyRegionClarity < 0.7
    || evidence.detailSpecificity < 0.65
    || evidence.alignmentAccuracy < 0.75
    || evidence.structureCorrespondence < 0.7
    || evidence.ambiguousDetailCoverage > 0.3
  ) return 'review'
  return 'pass'
}

function textureEffectivenessReason(evaluation: GalleryEvaluation, decision: 'review' | 'reject') {
  const evidence = evaluation.textureEffectiveness
  if (!evidence) return decision === 'reject' ? '关键区域贴图有效性不足' : '关键区域贴图有效性需要确认'
  const problems = [
    evidence.alignmentAccuracy < (decision === 'reject' ? 0.6 : 0.75) ? `对齐准确度 ${evidence.alignmentAccuracy.toFixed(2)}` : '',
    evidence.keyRegionClarity < (decision === 'reject' ? 0.55 : 0.7) ? `关键区域清晰度 ${evidence.keyRegionClarity.toFixed(2)}` : '',
    evidence.detailSpecificity < (decision === 'reject' ? 0.5 : 0.65) ? `有效细节明确度 ${evidence.detailSpecificity.toFixed(2)}` : '',
    evidence.ambiguousDetailCoverage > (decision === 'reject' ? 0.6 : 0.3) ? `含糊细节覆盖率 ${evidence.ambiguousDetailCoverage.toFixed(2)}` : '',
    evidence.structureCorrespondence < (decision === 'reject' ? 0.55 : 0.7) ? `结构对应性 ${evidence.structureCorrespondence.toFixed(2)}` : '',
    evidence.semanticDamage ? '已损伤关键语义' : '',
  ].filter(Boolean)
  return problems.length ? problems.join('；') : evidence.rationale || (decision === 'reject' ? '关键区域贴图有效性不足' : '关键区域贴图有效性需要确认')
}

export type FloatingDisposition = 'intentional' | 'defect' | 'uncertain'

const intentionalFloatingPattern = /魔法|法术|卡牌|光环|符文|浮游炮|无人机|漂浮武器|悬浮武器|环绕|magic|spell|card|halo|rune|drone|floating weapon|orbiting/i

export function getFloatingDisposition(issue: GalleryIssueEvidence): FloatingDisposition {
  if (issue.floatingIntent === 'detached_defect' || issue.expectedConnection === 'should_connect') return 'defect'
  const description = `${issue.region} ${issue.rationale}`
  const independentSemanticFloating = !issue.semanticDamage
    && issue.affectedArea <= 0.12
    && issue.readabilityLoss <= 0.2
    && intentionalFloatingPattern.test(description)
  if (issue.floatingIntent === 'intentional_design' || issue.expectedConnection === 'should_float' || independentSemanticFloating) return 'intentional'
  if (issue.floatingIntent === 'uncertain' || issue.expectedConnection === 'unknown') return 'uncertain'
  const legacyIntentEvidence = issue.designIntentAmbiguity >= 0.65
    && !issue.semanticDamage
    && issue.affectedArea <= 0.08
    && issue.readabilityLoss <= 0.15
    && intentionalFloatingPattern.test(description)
  return legacyIntentEvidence ? 'uncertain' : 'defect'
}

function floatingIssues(evaluation: GalleryEvaluation) {
  return evaluation.issues
    .filter((issue) => issue.category === 'component_floating')
    .map((issue) => ({ issue, disposition: getFloatingDisposition(issue) }))
}

function rejectionOnlyComesFromIntentionalFloating(evaluation: GalleryEvaluation, classifiedFloating: ReturnType<typeof floatingIssues>) {
  if (evaluation.eligibilityDecision !== 'REJECT') return false
  if (!classifiedFloating.some(({ disposition }) => disposition === 'intentional')) return false
  if (classifiedFloating.some(({ disposition }) => disposition !== 'intentional')) return false
  const nonFloatingFailure = evaluation.issues.some((issue) => issue.category !== 'component_floating' && (
    issue.semanticDamage
    || ['component_disconnected', 'component_intersection', 'identity_loss', 'feature_malformed', 'feature_unreadable', 'texture_projection_damage', 'texture_misalignment'].includes(issue.category)
  ))
  const nonFloatingRejectTag = evaluation.issueTags.some((tag) => !['floating_component_reject', 'floating_component_review', 'complex_attachment_review'].includes(tag) && tag.endsWith('_reject'))
  const nonFloatingGateFailure = Object.entries(evaluation.integrityGates).some(([key, gate]) => key !== 'mesh' && gate.status === 'fail')
  return !nonFloatingFailure && !nonFloatingRejectTag && !nonFloatingGateFailure
}

function materialLimitationCanBeReviewed(evaluation: GalleryEvaluation, hasTextureResources: boolean) {
  const limitedMaterial = needsMaterialReview(evaluation, hasTextureResources)
  if (!limitedMaterial) return false
  const visibleMaterialDamage = evaluation.issues.some((issue) =>
    ['texture_projection_damage', 'texture_misalignment', 'texture_stretch', 'texture_blur', 'texture_seam', 'texture_placeholder', 'material_discontinuity'].includes(issue.category)
    && (issue.semanticDamage || issue.readabilityLoss >= 0.45 || issue.severity >= 0.68)
  )
  const materialDamageTag = evaluation.issueTags.some((tag) => ['gallery_material_expression_reject', 'key_region_texture_damage_reject', 'missing_texture_regions_reject', 'face_blur_reject', 'front_large_blur_reject'].includes(tag))
  const nonMaterialRejectTag = evaluation.issueTags.some((tag) => [
    'render_failure_reject', 'body_missing_reject', 'severe_shape_damage_reject', 'black_surface_reject',
    'multiview_inconsistency_reject', 'normal_shading_error_reject', 'floating_component_reject',
  ].includes(tag))
  const nonMaterialGateFailure = Object.entries(evaluation.integrityGates).some(([key, gate]) => key !== 'texture' && gate.status === 'fail')
  const nonMaterialCriticalIssue = evaluation.issues.some((issue) =>
    !['texture_missing', 'texture_projection_damage', 'texture_misalignment', 'texture_stretch', 'texture_blur', 'texture_seam', 'texture_placeholder', 'material_discontinuity'].includes(issue.category)
    && (issue.semanticDamage || issue.severity >= 0.68)
  )
  return !visibleMaterialDamage && !materialDamageTag && !nonMaterialRejectTag && !nonMaterialGateFailure && !nonMaterialCriticalIssue
}

function needsMaterialReview(evaluation: GalleryEvaluation, hasTextureResources: boolean) {
  const supportedSimpleMaterial = hasReferenceSupportedSimpleMaterial(evaluation)
  return (!hasTextureResources && !supportedSimpleMaterial)
    || evaluation.materialEvidence.level === 'weak_monochrome'
    || (evaluation.materialEvidence.level === 'stylized_limited' && !isEffectivelyStylizedMaterial(evaluation.materialEvidence) && !supportedSimpleMaterial)
}

function hasUnresolvedDesign(evaluation: GalleryEvaluation) {
  return usesReferenceDesignRules(evaluation.rulesVersion) && (
    Boolean(evaluation.referenceAssessment?.unresolvedQuestions.length)
    || evaluation.issues.some((issue) => issue.category === 'design_intent_uncertain'
      || (['component_disconnected', 'component_intersection'].includes(issue.category) && issue.designIntentAmbiguity >= 0.5))
  )
}

export function postScreeningReason(evaluation: GalleryEvaluation, decision: PostScreeningDecision, _context?: string, hasTextureResources = evaluation.hasTexture, resources?: MaterialResourceAudit, skinAuditOverride?: SkinWeightAudit) {
  const baseDecision = applyVisualPostScreening(evaluation, _context, hasTextureResources, resources)
  const skinReason = skinDowngradeReason(baseDecision, skinAuditOverride ?? evaluation.skinWeightAudit)
  if (skinReason) return skinReason
  const current = classifyAsIs(evaluation, resources)
  if (current) return `${asIsDecisionLabels[current.decision]}：${current.reasons.join('；')}`
  const material = materialAdmission(resources ?? evaluation.materialResources, hasTextureResources ? 1 : 0)
  if (material.action === 'reject') return '拒绝：' + material.reason
  const appeal = appealAdmission(evaluation.appealScore)
  if (decision === 'REJECT' && evaluation.eligibilityDecision !== 'INVALID' && appeal.rejected) return '拒绝：' + appeal.reason
  if (decision === 'REVIEW' && material.action === 'review') return '人工审核：' + material.reason
  if (decision === 'REVIEW' && !appealAdmission(evaluation.appealScore).eligible) return '人工审核：' + appealAdmission(evaluation.appealScore).reason
  const texturePresenceConflict = isLegacyTexturePresenceConflict(evaluation, hasTextureResources)
  const classifiedFloating = floatingIssues(evaluation)
  const textureDecision = textureEffectivenessDecision(evaluation)
  if (decision === 'REJECT') {
    const detachedIssue = evaluation.issues.find((issue) => issue.category === 'component_disconnected' && (!usesReferenceDesignRules(evaluation.rulesVersion) || issue.designIntentAmbiguity < 0.5))
    if (detachedIssue) return `拒绝：存在本应连接却分离的部件（区域：${detachedIssue.region}）`
    const intersectionIssue = evaluation.issues.find((issue) => issue.category === 'component_intersection' && (!usesReferenceDesignRules(evaluation.rulesVersion) || issue.designIntentAmbiguity < 0.5))
    if (intersectionIssue) return `拒绝：存在不合理的部件穿插（区域：${intersectionIssue.region}）`
    const floatingDefect = classifiedFloating.find(({ disposition }) => disposition === 'defect')
    if (floatingDefect) return `拒绝：存在本应连接却漂浮的部件（区域：${floatingDefect.issue.region}）`
    if (textureDecision === 'reject') return `拒绝：关键区域贴图对齐、清晰度或有效细节不足（${textureEffectivenessReason(evaluation, 'reject')}）`
    if (evaluation.issueTags.some((tag) => ['face_blur_reject', 'front_large_blur_reject', 'key_region_texture_damage_reject', 'missing_texture_regions_reject', 'normal_shading_error_reject'].includes(tag))) return '\u62d2\u7edd\uff1a\u9762\u90e8\u3001\u5173\u952e\u7eb9\u7406\u6216\u660e\u6697\u8868\u73b0\u5b58\u5728\u4e0d\u53ef\u63a5\u53d7\u7684\u95ee\u9898'
    if (evaluation.materialEvidence.level === 'weak_monochrome' || (evaluation.materialEvidence.level === 'missing_or_damaged' && !texturePresenceConflict)) return '\u62d2\u7edd\uff1a\u6750\u8d28\u4fe1\u606f\u4e0d\u8db3\uff0c\u65e0\u6cd5\u6ee1\u8db3 Gallery \u5c55\u793a\u8981\u6c42'
    const criticalIssue = evaluation.issues.find(isHighImpactAppearanceIssue)
    if (criticalIssue) return `\u62d2\u7edd\uff1a${issueCategoryLabels[criticalIssue.category] ?? '\u5173\u952e\u5916\u89c2\u95ee\u9898'}\uff08\u533a\u57df\uff1a${criticalIssue.region}\uff1b\u53ef\u8bfb\u6027\u635f\u5931 ${criticalIssue.readabilityLoss.toFixed(2)}\uff1b\u591a\u89c6\u89d2\u6301\u7eed\u6027 ${criticalIssue.multiviewPersistence.toFixed(2)}\uff09`
    const values = dimensionValues(evaluation)
    const weak = criticalDimensions.filter((_, index) => values[index] < 0.72)
    if (weak.length) return `\u62d2\u7edd\uff1a\u5173\u952e\u8bc4\u5206\u8fc7\u4f4e\uff08${weak.map((key) => key === 'multiview' ? '\u5b8c\u6574\u5ea6' : key === 'shape' ? '\u5f62\u4f53' : key === 'surface' ? '\u8868\u9762' : '\u6750\u8d28').join('\u3001')}\uff09`
    return '\u62d2\u7edd\uff1a\u672a\u8fbe\u5230 Gallery \u4e8c\u6b21\u7b5b\u9009\u8d28\u91cf\u95e8\u69db'
  }
  if (decision === 'REVIEW') {
    if (hasIncompleteLocalReview(evaluation)) return `人工审核：关键区域局部核查未完成或证据不足（${evaluation.localReview?.message || '局部核查仍有未确认区域'}）`
    if (hasUnresolvedAutonomousConcerns(evaluation)) return `人工审核：自主观察仍保留未解决疑点（${evaluation.autonomousReview?.concerns.map((item) => item.summary).join('；') || '需要确认观察到的异常'}）`
    if (hasUnresolvedDesign(evaluation)) return `人工审核：设计意图仍有具体疑问（${evaluation.referenceAssessment?.unresolvedQuestions.join('；') || '需要确认异常属于原始设计还是生成缺陷'}）`
    const uncertainFloating = classifiedFloating.find(({ disposition }) => disposition === 'uncertain')
    if (uncertainFloating) return `人工审核：检测到悬浮部件，但无法确认是设计效果还是断件（区域：${uncertainFloating.issue.region}）`
    if (textureDecision === 'review') return `人工审核：关键区域贴图对齐、清晰度或有效细节处于边界状态（${textureEffectivenessReason(evaluation, 'review')}）`
    const intentionalFloating = classifiedFloating.find(({ disposition }) => disposition === 'intentional')
    if (intentionalFloating) return `人工审核：${intentionalFloating.issue.region}属于具有完整独立语义的设计型悬浮，不作为断件；当前审核来自 AI 原始判定或其他边界条件`
    if (texturePresenceConflict) return '\u4eba\u5de5\u5ba1\u6838\uff1aGLB \u5b9e\u9645\u5305\u542b\u8d34\u56fe\u8d44\u6e90\uff0c\u4f46\u65e7 AI \u7ed3\u679c\u8bef\u5224\u4e3a\u65e0\u8d34\u56fe\uff0c\u5df2\u6392\u9664\u8be5\u9519\u8bef\u60e9\u7f5a'
    if (needsMaterialReview(evaluation, hasTextureResources)) return '人工审核：材质表达或简化材质的设计依据需要确认，但当前未发现足以直接拒绝的外观损坏'
    return '\u4eba\u5de5\u5ba1\u6838\uff1a\u8fbe\u5230\u8fb9\u754c\u6761\u4ef6\uff0c\u9700\u4eba\u5de5\u786e\u8ba4'
  }
  return '\u901a\u8fc7\uff1a\u6ee1\u8db3 Gallery \u4e8c\u6b21\u7b5b\u9009\u6761\u4ef6'
}

export function applyVisualPostScreening(evaluation: GalleryEvaluation, context?: string, hasTextureResources = evaluation.hasTexture, resources?: MaterialResourceAudit): PostScreeningDecision {
  const current = classifyAsIs(evaluation, resources)
  if (current) return current.decision
  const material = materialAdmission(resources ?? evaluation.materialResources, hasTextureResources ? 1 : 0)
  if (material.action === 'reject') return 'REJECT'
  if (evaluation.eligibilityDecision !== 'INVALID' && appealAdmission(evaluation.appealScore).rejected) return 'REJECT'
  const texturePresenceConflict = isLegacyTexturePresenceConflict(evaluation, hasTextureResources)
  const classifiedFloating = floatingIssues(evaluation)
  const intentionalFloatingCorrection = rejectionOnlyComesFromIntentionalFloating(evaluation, classifiedFloating)
  const materialReviewCorrection = materialLimitationCanBeReviewed(evaluation, hasTextureResources)
  const textureDecision = textureEffectivenessDecision(evaluation)
  if (evaluation.eligibilityDecision === 'INVALID') return 'REJECT'
  if (textureDecision === 'reject') return 'REJECT'
  if (evaluation.eligibilityDecision === 'REJECT' && !texturePresenceConflict && !intentionalFloatingCorrection && !materialReviewCorrection) return 'REJECT'
  const structuralFailure = evaluation.issues.some((issue) => ['component_disconnected', 'component_intersection'].includes(issue.category) && (!usesReferenceDesignRules(evaluation.rulesVersion) || issue.designIntentAmbiguity < 0.5))
    || classifiedFloating.some(({ disposition }) => disposition === 'defect')
  if (structuralFailure) return 'REJECT'
  const uncertainFloating = classifiedFloating.some(({ disposition }) => disposition === 'uncertain')
  const criticalAppearanceFailure = evaluation.issues.some(isHighImpactAppearanceIssue)
  const criticalAppearanceTag = evaluation.issueTags.some((tag) => ['face_blur_reject', 'front_large_blur_reject', 'key_region_texture_damage_reject', 'missing_texture_regions_reject', 'normal_shading_error_reject'].includes(tag))
  if (criticalAppearanceFailure || criticalAppearanceTag) return 'REJECT'
  const values = dimensionValues(evaluation)
  if (texturePresenceConflict) values[2] = Math.max(values[2], 0.8)
  const below = (threshold: number) => values.filter((value) => value < threshold).length
  const reliefProfile = isReliefProfile(evaluation, context)
  const reliefBackException = reliefProfile && values[3] < 0.65 && values[3] >= 0.55 && values.slice(0, 3).every((value) => value >= 0.65) && evaluation.issues.every((issue) => issue.category !== 'backside_incomplete')
  if (below(0.65) >= 1 || below(0.72) >= 2) return reliefBackException ? 'REVIEW' : 'REJECT'
  if (hasIncompleteLocalReview(evaluation)) return 'REVIEW'
  if (evaluation.eligibilityDecision === 'PASS' && (below(0.8) >= 1 || below(0.85) >= 2)) return 'REVIEW'
  if (textureDecision === 'review') return 'REVIEW'
  if (uncertainFloating) return 'REVIEW'
  if (intentionalFloatingCorrection) return 'REVIEW'
  if (materialReviewCorrection) return 'REVIEW'
  if (texturePresenceConflict) return 'REVIEW'

  if (hasUnresolvedAutonomousConcerns(evaluation)) return 'REVIEW'
  if (hasUnresolvedDesign(evaluation)) return 'REVIEW'
  if (needsMaterialReview(evaluation, hasTextureResources)) return 'REVIEW'
  if (material.action === 'review' || !appealAdmission(evaluation.appealScore).eligible) return 'REVIEW'
  return evaluation.eligibilityDecision
}

/** Final admission: visual quality first, source skin quality can only downgrade one level. */
export function applyPostScreening(evaluation: GalleryEvaluation, context?: string, hasTextureResources = evaluation.hasTexture, resources?: MaterialResourceAudit, skinAuditOverride?: SkinWeightAudit): PostScreeningDecision {
  const visual = applyVisualPostScreening(evaluation, context, hasTextureResources, resources)
  return skinDecisionFor(visual, skinAuditOverride ?? evaluation.skinWeightAudit).decision
}
