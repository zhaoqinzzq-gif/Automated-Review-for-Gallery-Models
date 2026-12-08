import { isConfirmedSubjectDuplication, subjectDuplicationCategory } from './subjectComposition.ts'
import { appealAdmission, type AppealAdmission } from './admissionPolicy.ts'
import { materialAdmission, type MaterialAdmission, type MaterialResourceAudit } from './materialResourceAudit.ts'
import type { GalleryEvaluation, GalleryIssueCategory } from './galleryEvaluation.ts'
import type { CandidateAssessment, FindingAssessment, PolicyDecision } from './assessmentPolicy.ts'
import type { OpenFinding } from './autonomousReview.ts'

/** Classification is derived from saved evidence; raw AI reports are never rewritten. */
export const asIsRulesVersion = '2026-12-08-appeal-reject-floor-v4.4'
export type AsIsDecision = 'PASS' | 'REVIEW' | 'REJECT'
export type Acceptability = 'acceptable' | 'borderline' | 'unacceptable' | 'unresolved' | 'not_observed'
export const asIsDecisionLabels: Record<AsIsDecision, string> = {
  PASS: '通过', REVIEW: '人工审核', REJECT: '拒绝',
}
export const acceptabilityLabels: Record<Acceptability, string> = {
  acceptable: '原样可接受', borderline: '接受度边界', unacceptable: '原样不可接受', unresolved: '已见异常待判断', not_observed: '仅记录观察范围',
}
export type AsIsFinding = {
  findingId: string
  groupId: string
  region: string
  summary: string
  targetId: string
  frameId: string
  confidence: number | null
  evidenceValid: boolean
  acceptability: Acceptability
  ruleCode: string
  reason: string
}
export type AsIsClassification = {
  version: string
  sourceVersion: string
  originalDecision: string
  decision: AsIsDecision
  /** Execution completion and evidence sufficiency are not the quality decision. */
  runStatus: 'complete' | 'partial' | 'unknown'
  evidenceStatus: 'sufficient' | 'incomplete'
  profile: 'low_poly' | 'standard' | 'unknown'
  triangleCount: number | null
  reasons: string[]
  reasonCodes: string[]
  supportingFindingIds: string[]
  incompleteReasons: string[]
  findings: AsIsFinding[]
  candidateAssessments: CandidateAssessment[]
  observedRegionCount: number
  observedPartCount: number
  appeal: AppealAdmission
  material: MaterialAdmission
  materialResources?: MaterialResourceAudit
}

const structuralDamage = new Set<GalleryIssueCategory>([
  'component_missing', 'component_disconnected', 'surface_breakage', 'identity_loss', 'multiview_subject_duplication',
])
// These categories describe actual asset damage rather than mere reference fidelity.
// Legacy material_discontinuity can mean only a different reference colour, so a
// moderate record in that category is deliberately left borderline without more evidence.
const visibleDamage = new Set<GalleryIssueCategory>([
  ...structuralDamage, 'component_floating', 'component_intersection',
  'shape_deformation', 'proportion_failure', 'normal_shading_failure',
  'texture_missing', 'texture_projection_damage', 'texture_misalignment',
  'texture_stretch', 'texture_blur', 'texture_placeholder', 'backside_incomplete',
  'view_inconsistency', 'component_visibility_instability',
  'feature_unreadable', 'feature_malformed',
])
const minorCosmetic = new Set<GalleryIssueCategory>([
  'texture_misalignment', 'texture_blur', 'texture_seam', 'texture_stretch',
  'texture_projection_damage', 'material_discontinuity',
])
const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const isConfidence = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

/** A failed later view does not invalidate a successful earlier observation. */
function hasObservation(finding: OpenFinding, evaluation: GalleryEvaluation) {
  if (!hasText(finding.evidence) || !hasText(finding.summary) || !hasText(finding.frameId) || !hasText(finding.targetId)) return false
  const trace = evaluation.autonomousReview?.observations.find(t => t.targetId === finding.targetId)
  // executionError describes the subsequent camera move, not the analysis already obtained.
  if (!trace?.steps?.some(step => hasText(step.analysis))) return false
  if (trace.steps.some(step => step.frameId === finding.frameId && hasText(step.analysis))) return true
  // v2 often records joint-0 as evidence while the final observation is inspection-light.
  // Require a saved, successful screenshot for that same local target, not another region.
  if (finding.targetId === 'whole-model') return /^global-(front|back|hero|left|right|top|bottom)$/.test(finding.frameId)
  const target = evaluation.localReview?.targets.find(t => t.id === finding.targetId)
  const knownFrame = finding.frameId === finding.targetId + '-joint-0'
    || target?.visibilityReview?.steps.some(step => step.frameId === finding.frameId)
  return Boolean(knownFrame && target?.screenshot?.status === 'ready' && hasText(target.screenshot.detail))
}

/** Same cumulative-damage guard for classification and fixed deductions. IDs must already have valid evidence. */
export function confirmedCumulativeRejection(assessment:import('./assessmentPolicy.ts').DecisionAssessment, originals:OpenFinding[], eligibleIds:Set<string>):{findingIds:string[];groupIds:string[];reason:string}|null {
  const c=assessment.cumulativeDamage
  if(!c?.unacceptable||!hasText(c.reason)||!Array.isArray(c.findingIds)||new Set(c.findingIds).size!==c.findingIds.length)return null
  const rows=c.findingIds.map(id=>({f:originals.find(f=>f.findingId===id),a:assessment.findingAssessments.find(a=>a.findingId===id)}))
  if(rows.some(({f,a})=>!f||!a||!eligibleIds.has(f.findingId!)||f.status!=='confirmed'||f.impact==='minor'||!visibleDamage.has(f.category)||a.disposition!=='defect'||a.display==='extreme_closeup'||a.impact==='cosmetic'||a.confidence<.8||!isConfidence(a.confidence)||assessment.assessmentConflicts?.some(c=>c.findingId===f.findingId)))return null
  const groups=[...new Set(rows.map(({a})=>a!.groupId))]
  return groups.length>=2?{findingIds:[...c.findingIds],groupIds:groups,reason:c.reason}:null
}

/** Shared by final classification and scoring. Call only after validating the actual evidence frame. */
export function confirmedDamageRejection(f:OpenFinding,a:FindingAssessment):{code:string;reason:string}|null {
  if(f.status!=='confirmed'||a.disposition!=='defect'||a.confidence<.8||!isConfidence(a.confidence)||a.display==='extreme_closeup')return null
  if(!['minor','moderate','major'].includes(f.impact)||!['presentation','key_detail'].includes(a.display)||!['critical','secondary'].includes(a.importance))return null
  if(f.category===subjectDuplicationCategory)return isConfirmedSubjectDuplication(f.subjectComposition) ? rejection('multiview_subject_duplication_reject','至少两个真实模型视角确认同一主体被按多视图设定图布局重复生成，按资产组成规则拒绝。') : null
  if(f.outlineGroupId&&a.impact!=='unacceptable')return null // confirmed outline uses severe scoring, not automatic hard rejection
  if (a.impact === 'unacceptable' && f.category !== 'design_intent_uncertain') {
    return rejection('explicit_unacceptable', '正常展示或必要近景已有高置信度不可接受损伤证据；不考虑将来修复的可能。')
  }
  if (visibleDamage.has(f.category) && f.impact === 'major') {
    return rejection('major_visible_damage', '已确认严重的结构或外观损伤，且不是极端放大伪差，超出原样接受范围。')
  }
  if (visibleDamage.has(f.category) && f.impact === 'moderate') {
    if (a.display === 'presentation') return rejection('presentation_damage', '正常成品展示中已确认中度实际损伤；仍能识别或可以修复不再作为保留理由。')
    if (a.importance === 'critical') return rejection('critical_detail_damage', '必要关键部位近景中已确认中度实际损伤，超出原样接受范围；不要求整件模型完全失去识别。')
  }

  return null
}
const rejection=(code:string,reason:string)=>({code,reason})

function classifyFinding(a: FindingAssessment, f: OpenFinding | undefined, evaluation: GalleryEvaluation, lowPoly: boolean): AsIsFinding {
  const evidenceValid = Boolean(f && hasObservation(f, evaluation))
  const base = {
    findingId: a.findingId, groupId: a.groupId, region: f?.region ?? a.findingId,
    summary: f?.summary ?? '缺少原始观察记录', targetId: f?.targetId ?? '', frameId: f?.frameId ?? '',
    confidence: isConfidence(a.confidence) ? a.confidence : null, evidenceValid,
  }
  const result = (acceptability: Acceptability, ruleCode: string, reason: string): AsIsFinding => ({ ...base, acceptability, ruleCode, reason })
  if (a.disposition === 'evidence_gap') return result('not_observed', 'finding_evidence_gap', '此项只描述未观察范围，不计作缺陷，也不单独改变质量分类。')
  if (!f || !evidenceValid || !hasText(a.groupId) || !hasText(a.reason) || !isConfidence(a.confidence)) {
    return result('unresolved', 'invalid_finding_evidence', '缺少可追溯的有效观察或影响字段，不能据此确认缺陷或放行。')
  }
  if(f.category===subjectDuplicationCategory&&!isConfirmedSubjectDuplication(f.subjectComposition))return result('unresolved','subject_composition_unverified','主体重复尚未满足真实模型视角及结构化事实的确认条件。')
  const conflict=evaluation.policyDecision?.assessment.assessmentConflicts?.find(c=>c.findingId===a.findingId)
  if (conflict) return result('unresolved','assessment_conflict',conflict.message)
  if (f.status !== 'confirmed' || a.disposition === 'unresolved') {
    return result('unresolved', 'unconfirmed_finding', '原始证据仍未确认异常性质；不把疑似开口、遮挡或取景失败升级为缺陷。')
  }
  if (a.confidence < 0.8) return result('unresolved', 'low_defect_confidence', '缺陷存在置信度低于 0.80，保留疑点；置信度不代替严重程度。')
  if (!['minor', 'moderate', 'major'].includes(f.impact)
    || !['critical', 'secondary'].includes(a.importance)
    || !['presentation', 'key_detail', 'extreme_closeup'].includes(a.display)
    || !['cosmetic', 'repair', 'unacceptable'].includes(a.impact)) {
    return result('unresolved', 'invalid_finding_evidence', '展示尺度、重要性或影响程度缺失，不能安全应用接受度规则。')
  }
  if (a.disposition === 'intentional_design') return result('acceptable', 'supported_design', '已有证据支持属于设计表现，不作为生成缺陷。')
  if (a.disposition === 'low_poly_simplification') {
    if (lowPoly && f.category === 'surface_faceting' && a.importance === 'secondary' && f.impact !== 'major' && a.impact === 'cosmetic') {
      return result('acceptable', 'low_poly_tolerance', '实际三角面数小于 80,000；已确认只是非关键低模折面/圆润度下降，当前状态即可接受。')
    }
    return result('borderline', 'invalid_low_poly_exemption', '该项不满足低模折面豁免条件；低模不能豁免破洞、断连或关键贴图损伤。')
  }
  if (a.disposition === 'acceptable_cosmetic' && a.impact === 'cosmetic' && f.impact === 'minor' && !structuralDamage.has(f.category)) {
    return result('acceptable', 'accepted_cosmetic', '已确认属于不损害关键结构或识别的可接受瑕疵；按当前状态接受，不要求先修复。')
  }
  if (a.disposition !== 'defect') return result('borderline', 'inconsistent_assessment', '原始影响判断不一致，现有结构化证据不足以确定接受程度。')
  if (a.display === 'extreme_closeup') return result('borderline', 'display_scale_unverified', '只在极端放大尺度记录到异常，尚不足以据此拒绝正常展示。')
  const hard=confirmedDamageRejection(f,a)
  if(hard)return result('unacceptable',hard.code,hard.reason)
  if (a.importance === 'secondary' && f.impact === 'minor' && minorCosmetic.has(f.category) && a.impact !== 'unacceptable') {
    return result('acceptable', 'minor_secondary_cosmetic', '非关键部位的轻微局部色边、清晰度或材质瑕疵，按原样接受，不以修复为通过前提。')
  }
  return result('borderline', 'acceptability_boundary', '真实异常已记录，但现有影响程度、部位或展示尺度不足以认定不可接受；不把旧 repair 标签一律改成拒绝。')
}

/** Pure, deterministic replay: no AI calls, rendering, store writes, quotas or model IDs. */
export function classifyAsIs(evaluation: GalleryEvaluation, resourceOverride?: MaterialResourceAudit): AsIsClassification | null {
  const p: PolicyDecision | undefined = evaluation.policyDecision
  if (!p) return null
  const resources=resourceOverride ?? evaluation.materialResources ?? p.context.materialResources
  const material=materialAdmission(resources,p.context?.asset?.textureCount)
  const appeal=appealAdmission(evaluation.appealScore)
  const count = p.context?.asset?.triangleCount
  const triangleCount = Number.isSafeInteger(count) && (count ?? 0) > 0 ? count! : null
  const profile = triangleCount === null ? 'unknown' : triangleCount < 80000 ? 'low_poly' : 'standard'
  const incompleteReasons: string[] = []
  const incomplete = (message: string) => { if (!incompleteReasons.includes(message)) incompleteReasons.push(message) }
  const assessment = p.assessment
  const originalFindings = Array.isArray(p.findings) ? p.findings : []
  const assessments = Array.isArray(assessment?.findingAssessments) ? assessment.findingAssessments : []
  const coverage = Array.isArray(assessment?.coverageAssessments) ? assessment.coverageAssessments : []
  const candidates = Array.isArray(assessment?.candidateAssessments) ? assessment.candidateAssessments : []
  const traces = evaluation.autonomousReview?.observations ?? []
  const findings = assessments.map(a => {
    const matches = originalFindings.filter(f => f.findingId === a.findingId)
    const unique = matches.length === 1 && assessments.filter(other => other.findingId === a.findingId).length === 1
    return classifyFinding(a, unique ? matches[0] : undefined, evaluation, profile === 'low_poly')
  })
  const runStatus = traces.some(t => t.status === 'error') || evaluation.autonomousReview?.status === 'partial' || ['partial', 'error'].includes(evaluation.localReview?.status ?? '')
    ? 'partial' : evaluation.autonomousReview?.status === 'completed' ? 'complete' : 'unknown'
  if (runStatus === 'partial') incomplete('原始检查有未完成步骤；本次只重分类，不会自动补跑。')
  if (!assessment || !Array.isArray(p.findings) || !Array.isArray(assessment.findingAssessments)) incomplete('缺少完整的结构化问题记录。')
  for (const c of coverage) if (coverage.filter(other => other.targetId === c.targetId).length !== 1) incomplete(`${c.targetId}：覆盖结论重复。`)
  if (!traces.length || !traces.some(t => t.targetId === 'whole-model' && t.steps?.some(s => hasText(s.analysis)))) incomplete('缺少已完成的全局观察。')
  if (!coverage.some(c => c.targetId === 'whole-model')) incomplete('缺少全局覆盖评估。')
  for (const c of coverage) {
    if (!hasText(c.reason) || !hasText(c.observed)) incomplete(`${c.targetId}：覆盖依据不完整。`)
    if (!traces.some(t => t.targetId === c.targetId)) incomplete(`${c.targetId}：覆盖结论缺少对应的观察记录。`)
    if (c.state === 'decisive_gap' || c.state === 'technical_failure') incomplete(`${c.targetId}：${c.missing || c.reason}`)
    else if (!['sufficient', 'noncritical_gap'].includes(c.state)) incomplete(`${c.targetId}：覆盖状态无效。`)
  }
  for (const t of traces) {
    if (t.status === 'error' || t.error) incomplete(`${t.targetId}：${t.error || '观察失败。'}`)
    if (!coverage.some(c => c.targetId === t.targetId)) incomplete(`${t.targetId}：缺少覆盖结论。`)
    if (!t.steps?.some(step => hasText(step.analysis))) incomplete(`${t.targetId}：没有成功的质量观察记录。`)
  }
  // Old reports may have a truncated/re-numbered inspectionTargets list. The executed
  // local ledger retains stable IDs and is authoritative for diagnostic matching.
  for (const target of evaluation.localReview?.targets ?? evaluation.inspectionTargets ?? []) if (target.applicability !== 'not_applicable' && !coverage.some(c => c.targetId === target.id)) incomplete(`${target.id}：必要区域尚无覆盖结论。`)
  for (const t of p.technicalErrors ?? []) incomplete(`${t.targetId}：${t.message}`)
  for (const f of originalFindings) if (assessments.filter(a => a.findingId === f.findingId).length !== 1) incomplete(`${f.findingId}：缺少唯一的影响评估。`)
  for (const f of findings) if (['invalid_finding_evidence', 'finding_evidence_gap'].includes(f.ruleCode)) incomplete(`${f.region}：${f.reason}`)
  if (!p.context?.geometry || p.context.geometry.status !== 'ready' || p.context.geometry.truncated) incomplete('几何预检尚未完整完成。')
  for (const c of p.context?.geometry?.candidates ?? []) {
    const matches = candidates.filter(a => a.candidateId === c.id)
    if (matches.length !== 1 || !hasText(matches[0].reason)) incomplete(`${c.id}：结构候选缺少唯一有效的设计或缺陷判断。`)
  }
  for (const c of candidates) {
    if (!['intentional_design', 'confirmed_defect', 'unresolved'].includes(c.status)) incomplete(`${c.candidateId}：结构候选状态无效。`)
    if (c.status === 'confirmed_defect' && (!c.findingIds?.length || c.findingIds.some(id => !findings.some(f => f.findingId === id && f.evidenceValid && ['borderline', 'unacceptable'].includes(f.acceptability))))) incomplete(`${c.candidateId}：缺少可追溯的确认缺陷依据。`)
  }
  const evidenceStatus = incompleteReasons.length ? 'incomplete' : 'sufficient'
  const reasons: string[] = [], reasonCodes: string[] = [], supportingFindingIds: string[] = []
  const add = (code: string, reason: string) => { reasonCodes.push(code); reasons.push(reason) }
  const rejectedGroups = new Set<string>()
  for (const f of findings.filter(f => f.acceptability === 'unacceptable')) {
    supportingFindingIds.push(f.findingId)
    if (!rejectedGroups.has(f.groupId)) add(f.ruleCode, `${f.region}：${f.summary} ${f.reason}`)
    rejectedGroups.add(f.groupId)
  }
  // Require an explicit saved whole-asset impact judgement, not a count of moderate defects.
  const cumulative = assessment?.cumulativeDamage
  const cumulativeRule=assessment?confirmedCumulativeRejection(assessment,originalFindings,new Set(findings.filter(f=>f.evidenceValid&&['borderline','unacceptable'].includes(f.acceptability)).map(f=>f.findingId))):null
  if(cumulativeRule){add('confirmed_cumulative_damage','已有去重后的独立真实损伤及整体影响结论：'+cumulativeRule.reason);supportingFindingIds.push(...cumulativeRule.findingIds)}
  let decision: AsIsDecision
  // Rejection always wins over unrelated execution or coverage failures.
  if (supportingFindingIds.length || material.action === 'reject') {
    decision = 'REJECT'
    if (material.action === 'reject') add(material.code,material.reason)
  }
  else if (!assessment || originalFindings.some(f => assessments.filter(a => a.findingId === f.findingId).length !== 1)) {
    decision = 'REVIEW'
    add('invalid_saved_result', '已记录的问题缺少有效对应的影响判断；保留原记录供核对。')
  } else if (!traces.some(t => t.steps?.some(step => hasText(step.analysis)))) {
    decision = 'REVIEW'
    add('no_observation_result', '本轮未取得质量观察结果，无法形成质量结论。')
  } else if (appeal.rejected && evaluation.eligibilityDecision !== 'INVALID') {
    decision = 'REJECT'
    add('appeal_below_reject_threshold', appeal.reason)
  } else {
    const boundary = findings.filter(f => f.acceptability === 'borderline' || f.acceptability === 'unresolved')
    for (const f of boundary) add(f.ruleCode, `${f.region}：${f.summary} ${f.reason}`)
    if (cumulative?.unacceptable) add('unverified_cumulative_damage', '旧累计损伤结论缺少足够可追溯的独立损伤，不能直接用于拒绝。')
    if (material.action === 'review') add(material.code,material.reason)
    if (!appeal.eligible) add('appeal_below_threshold',appeal.reason)
    decision = reasons.length ? 'REVIEW' : 'PASS'
    if (decision === 'PASS') add('as_is_acceptable', '已看到的部分未确认不可接受损伤；按原样可接受。未观察部分不作推断。')
  }
  return {
    appeal, material, materialResources:resources,
    version: asIsRulesVersion, sourceVersion: p.version, originalDecision: p.decision,
    decision, runStatus, evidenceStatus, profile, triangleCount, reasons, reasonCodes,
    supportingFindingIds: [...new Set(supportingFindingIds)], incompleteReasons, findings,
    observedRegionCount: traces.filter(t => t.steps?.some(step => hasText(step.analysis))).length,
    observedPartCount: traces.reduce((sum,t) => sum + (t.qualityChecks?.length ?? 0),0),
    candidateAssessments: candidates.map(c => ({ ...c, findingIds: [...(c.findingIds ?? [])] })),
  }
}
