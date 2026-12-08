import { appealBaseDimensions } from './appealFormula.ts'
import { appealAdmission } from './admissionPolicy.ts'
import { materialAdmission } from './materialResourceAudit.ts'
import { classifyAsIs } from './asIsClassification.ts'
import type { GalleryEvaluation } from './galleryEvaluation.ts'
import type { OpenFinding, ObservationTrace } from './autonomousReview.ts'
import type { GeometryPrecheck } from './geometryPrecheck.ts'

export const assessmentPolicyVersion = '2026-10-22-material-appeal-policy-v4.2'
export type AssetProfile = { triangleCount: number | null; meshCount: number; textureCount: number; profile: 'low_poly' | 'standard' | 'unknown' }
export type PolicyContext = { version: string; asset: AssetProfile; geometry: GeometryPrecheck; materialResources?: import('./materialResourceAudit.ts').MaterialResourceAudit }
export type FindingAssessment = { findingId: string; groupId: string; disposition: 'defect' | 'acceptable_cosmetic' | 'low_poly_simplification' | 'intentional_design' | 'evidence_gap' | 'unresolved'; importance: 'critical' | 'secondary'; impact: 'cosmetic' | 'repair' | 'unacceptable'; display: 'presentation' | 'key_detail' | 'extreme_closeup'; confidence: number; reason: string }
export type CoverageAssessment = { targetId: string; state: 'sufficient' | 'noncritical_gap' | 'decisive_gap' | 'technical_failure'; observed: string; missing: string; reason: string }
export type CandidateAssessment = { candidateId: string; status: 'intentional_design' | 'confirmed_defect' | 'unresolved'; findingIds: string[]; reason: string }
export type AssessmentConflict = { findingId:string; code:'unconfirmed_upgrade'|'invalid_low_poly_exemption'|'structural_cosmetic_conflict'; message:string; originalDisposition:FindingAssessment['disposition']; originalImpact:FindingAssessment['impact']; category:OpenFinding['category']; frameId:string }
export type DecisionAssessment = { assessmentConflicts?: AssessmentConflict[]; findingAssessments: FindingAssessment[]; coverageAssessments: CoverageAssessment[]; materialAssessment: {designSupported:boolean;reason:string}; candidateAssessments: CandidateAssessment[]; cumulativeDamage: { unacceptable: boolean; findingIds: string[]; reason: string } }
export type PolicyDecision = { version: string; decision: 'PASS' | 'REVIEW' | 'REJECT'; reasons: string[]; reasonCodes: string[]; supportingFindingIds: string[]; appealScoreSource?: 'evidence_formula'; rawScores: { retentionProbability: number; appealScore: number; decisionConfidence: number }; context: PolicyContext; assessment: DecisionAssessment; findings: OpenFinding[]; technicalErrors: Array<{ targetId: string; message: string }> }
export function assetProfile(triangleCount: number | null, meshCount: number, textureCount: number): AssetProfile {
  const valid = Number.isSafeInteger(triangleCount) && (triangleCount ?? 0) > 0
  return { triangleCount: valid ? triangleCount : null, meshCount, textureCount, profile: !valid ? 'unknown' : triangleCount! < 80000 ? 'low_poly' : 'standard' }
}
const str = { type: 'string' }
const array = (properties: Record<string, unknown>, maxItems = 64) => ({ type: 'array', maxItems, items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } })
export const decisionAssessmentProperties = {
  materialAssessment:{type:'object',additionalProperties:false,required:['designSupported','reason'],properties:{designSupported:{type:'boolean'},reason:str}},
  findingAssessments: array({ findingId: str, groupId: str, disposition: { type: 'string', enum: ['defect','acceptable_cosmetic','low_poly_simplification','intentional_design','evidence_gap','unresolved'] }, importance: { type: 'string', enum: ['critical','secondary'] }, impact: { type: 'string', enum: ['cosmetic','repair','unacceptable'] }, display: { type: 'string', enum: ['presentation','key_detail','extreme_closeup'] }, confidence: { type: 'number', minimum: 0, maximum: 1 }, reason: str }),
  coverageAssessments: array({ targetId: str, state: { type: 'string', enum: ['sufficient','noncritical_gap','decisive_gap','technical_failure'] }, observed: str, missing: str, reason: str }, 16),
  candidateAssessments: array({ candidateId: str, status: { type: 'string', enum: ['intentional_design','confirmed_defect','unresolved'] }, findingIds: { type: 'array', maxItems: 16, items: str }, reason: str }, 8),
  cumulativeDamage: { type: 'object', additionalProperties: false, required: ['unacceptable','findingIds','reason'], properties: { unacceptable: { type: 'boolean' }, findingIds: { type: 'array', maxItems: 16, items: str }, reason: str } },
}
export const policyInstructions = [
 '对category=multiview_subject_duplication，仅以其subjectComposition中来自至少两个真实模型视角的明确事实判断：已确认同主体、多副本、设定图式排版且无合理组合依据，是资产组成缺陷，disposition=defect、importance=critical、display=presentation、impact=unacceptable；不能因为参考图同样有多视图就按intentional_design豁免。疑似仍保留unresolved。该同一误生成造成的主体副本及重复局部片段共享一个groupId，不再作为漂浮/缺件另算；独立的真实损伤仍独立记录。',
 '本次采用已见质量分类规则v4。程序给出的triangleCount是实际三角面数；0<面数<80000为低模，未知不能当低模。不得按文件名、编号、预期通过率或百分位决定分类。',
 '低模的均匀折面、几何白模中的折痕及圆润度下降可接受；前提是轮廓完整、关键连接和识别特征成立。破洞、缺片、断连、异常黑面、持续法线损坏、关键贴图错位或识别损坏不能用低模豁免。',
 '先记录成品展示/必要关键部位近景的实际损伤。未看到、被遮挡或取景失败不等于缺陷；风格简化不是损伤；极端放大下的小瑕疵不自动拒绝。',
 'geometry.candidates是实际开放网格边界的本地候选，不是缺陷答案。正常面片、开背薄壳、假厚度不自动算损伤。只评已见边缘的展示影响；未定位到或看不到不需继续检查，也不因候选未决而自动人审。位置取center/boundaryPoints/meshId，不猜语义部位。',
 '按已看到的有效证据判断原样质量。未见、遮挡、预算用尽和技术失败只记观察范围，不单独转人工审核或降低质量分；不能把未见写成正常。具体已见异常但设计或接受度仍难判断可人审；确认不可接受损伤可拒绝。',
 '评分阶段 findings 必须为空，不新增/改写观察。findingAssessments必须逐条覆盖已提供findingId；同一损伤的跨角度重复记录使用相同groupId。仅未看到用evidence_gap；实际看到异常但性质未定用unresolved，不能升级成确认缺陷。',
 '低模折面豁免还要求importance=secondary，并明确是圆润度变化，主体轮廓/连接/识别仍完整；侵害关键轮廓必须作为defect或unresolved。',
 'acceptable_cosmetic不是免扣分：已经确认的轻微瑕疵仍由固定规则扣分。component_missing、component_disconnected、surface_breakage、identity_loss以及major问题不得归为acceptable_cosmetic；性质有冲突用unresolved，保留原观察不改写。',
 'acceptable_cosmetic只用于已见、影响局部近看整洁度而不破坏关键连接/识别的可接受瑕疵。low_poly_simplification只用于低模surface_faceting，不包括法线着色或其他结构/材质缺陷。unacceptable要求有明确成品/关键近景损伤和理由，不能按moderate数量自动升级。',
 'coverageAssessments逐项覆盖whole-model和所有观察targetId。sufficient表示决定结论的证据充分，不要求每个隐蔽内部接触面都看到；noncritical_gap必须说明已核实的外露结构及剩余遮挡为何不影响判断。未完成质量观察、关键部位未看清仍保留decisive_gap/technical_failure。',
 'candidateAssessments逐项覆盖候选ID。intentional_design必须明确对应设计依据；confirmed_defect必须引用已确认的findingIds；未决不能省略。多个视角的同一空域不是多个独立缺陷。',
 'cumulativeDamage只用于去重后多个独立的真实损伤合起来使模型不适合展示，必须引用已确认findingIds并说明整体影响。不是两个中度就拒绝；孤立小饰纹不当作主体损坏。',
 'materialResources是本地读取文件的资源事实，优先于图片猜测。没有源文件材质、颜色贴图或顶点色的默认白模不能解释成纯色设计。只有明确的材质颜色或顶点色可作为无图片贴图的颜色表达依据；法线/粗糙度不等同颜色贴图。已知资源缺失属于检测结果，不是未观察部位。',
 '原始保留概率与置信度分别保留；吸引力按当前请求协议由程序计算或保留旧版字段，不截到0.69，也不以总分掩盖结构硬伤。通过的含义是适合进入展示筛选下一阶段，允许当前即可接受的小瑕疵；并非完美无瑕。',
].join('\n')
function requireText(value: unknown, name: string) { if (typeof value !== 'string' || !value.trim()) throw new Error('分类证据缺少 '+name) }
function sameIds(rows: Array<Record<string, any>>, key: string, expected: string[]) {
 if (!Array.isArray(rows) || rows.some(x=>!x||typeof x!=='object') || rows.length !== expected.length || new Set(rows.map(x=>x[key])).size!==rows.length || rows.some(x=>!expected.includes(x[key]))) throw new Error('分类证据ID覆盖不完整：'+key)
}
export function identifyFindings(findings: OpenFinding[]): OpenFinding[] {
  const used = new Set<string>()
  return findings.map((finding, i) => { let id = finding.findingId || `${finding.targetId}/finding-${i+1}`; if (used.has(id)) id = `${finding.targetId}/${id}/${i+1}`; used.add(id); return { ...finding, findingId: id } })
}
export function validateDecisionAssessment(raw: any, findings: OpenFinding[], traces: ObservationTrace[], context: PolicyContext): DecisionAssessment {
 if(!raw||!Array.isArray(findings)||!Array.isArray(traces))throw new Error('分类证据无效')
 sameIds(raw.findingAssessments,'findingId',findings.map(x=>x.findingId!));sameIds(raw.coverageAssessments,'targetId',traces.map(x=>x.targetId));sameIds(raw.candidateAssessments,'candidateId',context.geometry.candidates.map(x=>x.id))
 const assessmentConflicts:AssessmentConflict[]=[]
 for (const a of raw.findingAssessments as FindingAssessment[]) {
  const f=findings.find(x=>x.findingId===a.findingId)!;requireText(a.groupId,'groupId');requireText(a.reason,'问题理由')
  if (!['defect','acceptable_cosmetic','low_poly_simplification','intentional_design','evidence_gap','unresolved'].includes(a.disposition) || !['critical','secondary'].includes(a.importance) || !['cosmetic','repair','unacceptable'].includes(a.impact) || !['presentation','key_detail','extreme_closeup'].includes(a.display) || !Number.isFinite(a.confidence)||a.confidence<0||a.confidence>1) throw new Error('问题影响字段无效')
  const conflict=(code:AssessmentConflict['code'],message:string)=>assessmentConflicts.push({findingId:a.findingId,code,message,originalDisposition:a.disposition,originalImpact:a.impact,category:f.category,frameId:f.frameId})
  if(!['unresolved','evidence_gap'].includes(a.disposition)&&f.status!=='confirmed')conflict('unconfirmed_upgrade','原观察仍是疑点，汇总却将其升级为确认；不采纳升级，不据此扣分或放行，保留证据供审核。')
  if(a.disposition==='low_poly_simplification'&&(context.asset.profile!=='low_poly'||a.importance!=='secondary'||f.category!=='surface_faceting'||f.impact==='major'||a.impact!=='cosmetic'))conflict('invalid_low_poly_exemption','低模豁免与面数、类别或影响条件冲突；不能据此豁免或直接拒绝，保留原观察供审核。')
  if(a.disposition==='acceptable_cosmetic'&&(a.impact!=='cosmetic'||f.impact==='major'||['component_missing','component_disconnected','surface_breakage','identity_loss'].includes(f.category)))conflict('structural_cosmetic_conflict','原观察记录了结构损伤或较大影响，汇总却归为普通可接受瑕疵；不自动放行、不凭冲突直接拒绝，保留原问题及固定扣分供审核。')
 }
 for (const a of raw.coverageAssessments as CoverageAssessment[]) {
  requireText(a.reason,'覆盖理由');requireText(a.observed,'已观察内容');if(typeof a.missing!=='string'||!['sufficient','noncritical_gap','decisive_gap','technical_failure'].includes(a.state))throw new Error('覆盖分类无效')
  if(a.state!=='sufficient')requireText(a.missing,'缺少的证据')
 }
 for (const c of raw.candidateAssessments as CandidateAssessment[]) {
  requireText(c.reason,'结构候选结论');if(!['intentional_design','confirmed_defect','unresolved'].includes(c.status)||!Array.isArray(c.findingIds)||c.findingIds.some(id=>!findings.some(f=>f.findingId===id)))throw new Error('结构候选引用无效')
  if(c.status==='confirmed_defect'&&c.findingIds.some(id=>!findings.some(f=>f.findingId===id&&["geometry-"+c.candidateId,'whole-model'].includes(f.targetId))))throw new Error('结构候选不得借用其他部位的问题')
  if(c.status==='confirmed_defect'&&(!c.findingIds.length||c.findingIds.some(id=>!raw.findingAssessments.some((a:FindingAssessment)=>a.findingId===id&&(a.disposition==='defect'||assessmentConflicts.some(conflict=>conflict.findingId===id))))))throw new Error('结构缺陷需要已确认的问题依据')
 }
 if(!raw.materialAssessment||typeof raw.materialAssessment.designSupported!=='boolean')throw new Error('材质设计依据无效')
 requireText(raw.materialAssessment.reason,'材质设计依据')
 const cumulative=raw.cumulativeDamage
 if(!cumulative||typeof cumulative.unacceptable!=='boolean'||!Array.isArray(cumulative.findingIds)||new Set(cumulative.findingIds).size!==cumulative.findingIds.length||cumulative.findingIds.some((id:string)=>!findings.some(f=>f.findingId===id)))throw new Error('累计损伤依据无效')
 if(cumulative.unacceptable)requireText(cumulative.reason,'累计损伤理由')
 return { ...(assessmentConflicts.length?{assessmentConflicts}:{}),materialAssessment:raw.materialAssessment,findingAssessments:raw.findingAssessments, coverageAssessments:raw.coverageAssessments, candidateAssessments:raw.candidateAssessments, cumulativeDamage:cumulative }
}
export function decideFromEvidence(context: PolicyContext, assessment: DecisionAssessment, findings: OpenFinding[], traces: ObservationTrace[], scores: PolicyDecision['rawScores']): PolicyDecision {
 assessment=validateDecisionAssessment(assessment,findings,traces,context)
 for(const value of Object.values(scores))if(!Number.isFinite(value)||value<0||value>1)throw new Error('原始评分无效')
 const reasons:string[]=[],codes:string[]=[],support:string[]=[]
 const add=(code:string,reason:string)=>{codes.push(code);reasons.push(reason)}
 const conflictIds=new Set(assessment.assessmentConflicts?.map(c=>c.findingId)??[])
 const defects=assessment.findingAssessments.filter(a=>a.disposition==='defect'&&!conflictIds.has(a.findingId))
 const unacceptable=defects.filter(a=>a.impact==='unacceptable'&&a.confidence>=.8&&a.display!=='extreme_closeup'&&findings.some(f=>f.findingId===a.findingId&&f.status==='confirmed'))
 for(const a of unacceptable){add('confirmed_unacceptable_damage',a.reason);support.push(a.findingId)}
 const c=assessment.cumulativeDamage;const combined=defects.filter(a=>c.findingIds.includes(a.findingId)&&a.impact!=='cosmetic'&&a.confidence>=.8&&a.display!=='extreme_closeup')
 if(c.unacceptable&&new Set(combined.map(a=>a.groupId)).size>=2&&combined.length===c.findingIds.length){add('cumulative_confirmed_damage',c.reason);support.push(...c.findingIds)}
 const material = materialAdmission(context.materialResources, context.asset.textureCount)
 if(material.action==='reject')add(material.code,material.reason)
 let decision:PolicyDecision['decision']=codes.length?'REJECT':'PASS'
 const technicalErrors=traces.filter(t=>t.status!=='completed').map(t=>({targetId:t.targetId,message:t.error||'质量观察未完成'}))
 if(decision!=='REJECT') {
  for(const conflict of assessment.assessmentConflicts??[])add('assessment_conflict',conflict.findingId+'：'+conflict.message)
  const appeal=appealAdmission(scores.appealScore)
  if(!appeal.eligible)add('appeal_below_threshold',appeal.reason)
  if(material.action==='review')add(material.code,material.reason)
  if(!traces.some(t=>t.steps.some(s=>s.analysis?.trim())))add('no_observation_result','本轮没有取得质量观察结果，无法给出质量结论。')
  for(const a of assessment.findingAssessments)if(a.disposition==='unresolved'||(a.disposition==='defect'&&a.impact!=='cosmetic'))add('unresolved_or_repair_damage',a.reason)
  if(c.unacceptable&&!codes.includes('cumulative_confirmed_damage'))add('unverified_cumulative_damage','累计影响尚未由足够独立且可靠的损伤证据支持。')
  if(codes.length)decision='REVIEW'
 }
 if(decision==='PASS')add('adequate_evidence_acceptable_quality','已见部分未确认不可接受损伤；合理低模简化和原样可接受瑕疵可通过，未观察部分不作推断。')
 return { version:assessmentPolicyVersion,decision,reasons,reasonCodes:codes,supportingFindingIds:[...new Set(support)],rawScores:{...scores},context,assessment,findings,technicalErrors }
}
export function applyEvidenceDecision(evaluation: GalleryEvaluation, policy: PolicyDecision): GalleryEvaluation {
 const decision=policy.decision,score=policy.rawScores.retentionProbability
 const {mesh,texture,semantic,multiview}=evaluation.integrityGates
 const gates:GalleryEvaluation['integrityGates']={mesh:{...mesh,status:'pass' as const,reasons:[] as string[]},texture:{...texture,status:'pass' as const,reasons:[] as string[]},semantic:{...semantic,status:'pass' as const,reasons:[] as string[]},multiview:{...multiview,status:'pass' as const,reasons:[] as string[]}}
 for(const gate of Object.values(gates))gate.confidence=policy.rawScores.decisionConfidence
 for(const a of policy.assessment.findingAssessments){if(!['defect','unresolved'].includes(a.disposition))continue;const f=policy.findings.find(f=>f.findingId===a.findingId)!;const key=f.dimension==='material'?'texture':f.dimension==='multiview'?'multiview':['feature_unreadable','feature_malformed','identity_loss','multiview_subject_duplication'].includes(f.category)?'semantic':'mesh';if(a.disposition!=='defect'||a.impact!=='cosmetic'){gates[key].status='review';gates[key].reasons.push(a.reason)}}
 if(policy.reasonCodes.some(c=>['bare_default_surface','broken_color_resource'].includes(c))){gates.texture.status='fail';gates.texture.reasons.push(...policy.reasons)}
 // Overall classification lives only in policyDecision. Do not propagate a local REVIEW to unrelated gates.
 for(const id of policy.supportingFindingIds){const f=policy.findings.find(x=>x.findingId===id)!;const key=f.dimension==='material'?'texture':f.dimension==='multiview'?'multiview':['feature_unreadable','feature_malformed','identity_loss','multiview_subject_duplication'].includes(f.category)?'semantic':'mesh';Object.assign(gates[key],{status:'fail',confidence:policy.rawScores.decisionConfidence});gates[key].reasons.push(f.summary)}
 return {...evaluation,policyDecision:policy,rulesVersion:policy.version,score,retentionProbability:score,appealScore:policy.rawScores.appealScore,decisionConfidence:policy.rawScores.decisionConfidence,eligibilityDecision:decision,integrityGates:gates,gate:decision==='REJECT'?'GALLERY_REJECT':decision==='REVIEW'?'GALLERY_REVIEW':'GALLERY_CANDIDATE',grade:decision==='REJECT'?'Fail':decision==='REVIEW'?'C':score>=.87?'S':score>=.8?'A':'B',rejectionReasons:decision==='REJECT'?policy.reasons:[]}
}

/** Reserve a structural observation for every geometry candidate, independent of AI target omissions. */
export function appendGeometryTargets<T extends import('./localInspection.ts').InspectionTarget>(targets: T[], context?: PolicyContext): Array<T | import('./localInspection.ts').InspectionTarget> {
 if(!context)return targets
 const structural=context.geometry.candidates.map(c=>({id:'geometry-'+c.id,kind:'other' as const,applicability:'visible' as const,region:`大型开口候选 ${c.id}`,rationale:c.reason+'；核对设计朝向、开口边缘和覆盖关系，不能按低模折面豁免。',locations:[{view:c.view,...c.bounds}],geometryCandidateId:c.id,geometryAnchors:c.anchors.map(a=>a.point),geometryCandidate:c}))
 return [...targets,...structural]
}
export function completePolicyEvaluation(evaluation: GalleryEvaluation, raw: any, context: PolicyContext, findings: OpenFinding[], traces: ObservationTrace[], scores: PolicyDecision['rawScores']) {
 const assessment=validateDecisionAssessment(raw,findings,traces,context)
 // Use one saved weighted base for the reported visual score and final appeal arithmetic.
 const breakdown=evaluation.appealScoreBreakdown
 if(breakdown)evaluation={...evaluation,visualScore:breakdown.weightedBase,dimensions:appealBaseDimensions(breakdown)}
 const effectiveScores=evaluation.appealScoreBreakdown ? {...scores,appealScore:evaluation.appealScoreBreakdown.finalScore} : scores
 const policy=decideFromEvidence(context,assessment,findings,traces,effectiveScores)
 if(evaluation.appealScoreBreakdown)policy.appealScoreSource='evidence_formula'
 evaluation = {...evaluation,materialResources:context.materialResources ?? evaluation.materialResources}
 const initial = applyEvidenceDecision(evaluation,policy)
 const current = classifyAsIs(initial)
 return current ? applyEvidenceDecision(evaluation,{...policy,decision:current.decision,reasons:current.reasons,reasonCodes:current.reasonCodes,supportingFindingIds:current.supportingFindingIds}) : initial
}
