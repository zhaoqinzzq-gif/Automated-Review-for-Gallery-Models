import { readOutlineObservations, outlineSuspicionDeduction, outlineStatusLabels, type OutlineObservation } from './outlineObservation.ts'
import { isConfirmedSubjectDuplication, subjectDuplicationCategory } from './subjectComposition.ts'
import { confirmedDamageRejection, confirmedCumulativeRejection } from './asIsClassification.ts'
import { materialAdmission } from './materialResourceAudit.ts'
import { appealPenaltyRules, appealPenaltyTiers, defaultPenaltyKind, tieredPenalty, hardRejectPenalty, minimumHardRejectDeduction, type AppealPenaltyKind, type AppealPenaltyCode, type PenaltySeverity } from './appealPenaltyPolicy.ts'
export { appealPenaltyRules, appealPenaltyTiers, defaultPenaltyKinds } from './appealPenaltyPolicy.ts'
export type { AppealPenaltyCode } from './appealPenaltyPolicy.ts'
import type { GalleryDimensionScore, GalleryIssueCategory } from './galleryEvaluation.ts'
import type { OpenFinding, InspectionFrame } from './autonomousReview.ts'
import type { DecisionAssessment, PolicyContext } from './assessmentPolicy.ts'
import type { LocalInspectionEvidence } from './localInspection.ts'

export const appealFormulaVersion = '2026-11-06-evidence-appeal-v6'
export const appealWeights = { contour: .20, shape: .24, surface: .20, material: .18, multiview: .18 } as const
export type AppealDimension = keyof typeof appealWeights
const dimensionNames = { contour: '轮廓', shape: '形体', surface: '表面', material: '材质', multiview: '多视角完整度' }
/** Preserve legacy arithmetic for legacy callers; new evaluations use appealPenaltyRules below. */
export const legacyAppealPenaltyRules = {
  key_region_texture_damage_review: { label: '重点区域贴图损伤', points: .08 },
  texture_projection_damage_review: { label: '贴图投射损伤', points: .04 },
  texture_blur_review: { label: '贴图模糊', points: .04 },
  texture_stretch_review: { label: '贴图拉伸', points: .04 },
  texture_seam_review: { label: '纹理接缝', points: .03 },
  surface_faceting_review: { label: '非设计性表面折面', points: .04 },
  shape_intersection_review: { label: '不合理形体穿插', points: .04 },
  floating_component_review: { label: '非设计性悬浮部件', points: .04 },
  hole_or_open_boundary_review: { label: '可见破洞或开放边界损伤', points: .04 },
  silhouette_fragment_review: { label: '轮廓碎片', points: .05 },
  silhouette_break_review: { label: '轮廓断裂', points: .05 },
  back_detail_drop_review: { label: '背面细节衰减', points: .03 },
  key_region_texture_damage_reject: { label: '严重重点区域贴图损伤', points: .38 },
  face_blur_reject: { label: '严重脸部模糊', points: .42 },
  front_large_blur_reject: { label: '严重正面大面积模糊', points: .28 },
  missing_texture_regions_reject: { label: '严重关键区域贴图缺失', points: .22 },
  normal_shading_error_reject: { label: '严重法线／着色异常', points: .18 },
  black_surface_reject: { label: '严重大面积黑面', points: .16 },
  no_texture: { label: '本地确认无有效颜色表达', points: .10 },
} as const
const factCategories: Record<string,readonly GalleryIssueCategory[]> = { ...Object.fromEntries(Object.entries(appealPenaltyTiers).map(([key,rule])=>[key,rule.categories])), none:[] }
export type AppealPenaltyFact = { findingId: string; kind: string; reason: string; frameId: string }
export type AppealEvidenceInput = { dimensions: Record<AppealDimension, number>; appealPenaltyFacts: AppealPenaltyFact[] }
const text = { type: 'string' }
export const appealEvidenceProperties = {
  appealPenaltyFacts: { type: 'array', maxItems: 64, items: { type: 'object', additionalProperties: false, required: ['findingId','kind','reason','frameId'], properties: { findingId: text, kind: { type: 'string', enum: Object.keys(factCategories) }, reason: text, frameId: text } } },
}
export const appealFormulaInstructions = [
  'outlineGroupId标识通过已有图附带观察确认的轮廓线问题，按原category返回对应固定类型并说明实际影响。严重怀疑/轻微怀疑不在findings中，不得从traces文字中新增它们作为确认问题或unresolved finding，不因描边未确认而降低五维或要求人工审核。程序独立应用其约定分值。确认的描边按严重档；是否硬拒绝仍要求实际不可接受影响依据，不能只因确认就填写unacceptable。同一描边跨视角或与普通贴图问题重复时共享groupId，不重复计数。',
  'multiview_subject_duplication 是主体组成问题：已确认时固定扣分由本地规则处理，不随副本数增加；这些副本及重复局部残片共用同一groupId，不能再按漂浮、缺件或断连重复申报。同一模型不同照片里出现同一主体不构成此问题；正常套装不构成此问题。',
  '最终展示吸引力由程序根据既有五维权重及固定扣分表计算。不要返回appealScore、总吸引力分、扣分金额或另一套吸引力基础评分；原有dimensions五维保持不变。',
  '原五维仍评估模型的整体表达质量；不要在五维内预先套用下面的固定扣分数值，也不要把同一问题换名重复申报。固定金额只由程序应用一次。',
  '你的任务是依据已上传全局图、输入参考图和局部多轮核查记录，逐条说明实际确认的问题类别、位置、证据和性质；没有就不编造，未确认就保留疑点。程序决定触发哪个扣分项和扣多少。',
  '是否命中硬拒绝由程序用与最终分类相同的证据规则判断；AI不返回扣分金额。正常展示中已确认中度损伤、关键部位中度损伤等，不能因原impact只是moderate而继续扣一般档。',
  '所有已确认的真实瑕疵（包括acceptable_cosmetic）按原观察impact的minor/moderate/major档扣分；可接受只是分类结论，不是免扣分理由。不要为降低扣分更改原观察程度；设计与低模豁免需要真实依据。',
  'appealPenaltyFacts逐条覆盖已提供findingId，每个问题仅选择一个最具体的图像问题类型。frameId必须等于原问题的真实证据帧；不要新增或重新诊断问题。优先用原category对应的普通类型；只有真实面部/关键部位/正面整体证据才使用细分类型。除design_intent_uncertain外每个类别已有普通固定项，不得用none绕过。',
  'face_blur表示实际脸部模糊；front_large_blur表示全局正面主要展示区域大面积模糊，不适用于小局部。key_texture_damage和missing_texture_regions必须有关键部位证据。normal_shading_error和black_surface不能只因灰模图较暗就认定。只描述事实，程序以原观察impact确定扣分档位，不用可接受/不可接受标签作为扣分开关。极端放大证据不直接触发严重档。',
  '输入图用于核对设计意图：纯色、合理低模折面、夸张比例、非对称、正常遮挡不自动成为缺陷。不能为了触发扣分将正常设计或未观察区域改成已确认损伤。同一损伤跨视角保持同一groupId，不重复计数。',
  '颜色贴图、显式材质颜色、顶点色、UV、蒙皮等是否存在以及数据是否有效，以本地模型检测为准；不从截图猜测文件数据。画面中是否模糊、错位、断裂或设计不符，依据图像证据判断。',
].join('\n')
export function validateAppealEvidence(raw: unknown, findings: OpenFinding[], frames?: Array<{id: string; targetId: string}>) {
  const data = raw as AppealEvidenceInput
  const hasText = (x: unknown): x is string => typeof x === 'string' && !!x.trim()
  if (!data || typeof data !== 'object') throw Error('缺少问题核验结果')
  if (Object.hasOwn(data,'appealScore') || Object.hasOwn(data,'appealBasis')) throw Error('新计分协议不接收AI吸引力或额外基础评分')
  for (const key of Object.keys(appealWeights) as AppealDimension[]) {
    const value=data.dimensions?.[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value<0 || value>1) throw Error('原有五维评分无效：'+key)
  }
  const facts = data?.appealPenaltyFacts
  if (!Array.isArray(facts) || facts.length !== findings.length || new Set(facts.map(f => f?.findingId)).size !== findings.length) throw Error('吸引力扣分依据没有逐条覆盖问题')
  const matchedFacts:AppealPenaltyFact[]=[]
  for (const fact of facts) {
    const finding = findings.find(f => f.findingId === fact.findingId)
    if (!finding || !hasText(fact.reason) || fact.frameId !== finding.frameId || !Object.hasOwn(factCategories, fact.kind)) throw Error('吸引力扣分引用无效')
    const mismatch=fact.kind==='none'||!factCategories[fact.kind].includes(finding.category)
    const fallback=mismatch?defaultPenaltyKind(finding.category):undefined
    if(mismatch&&!fallback&&fact.kind!=='none')throw Error('吸引力扣分类型与原观察不符')
    matchedFacts.push(fallback?{...fact,kind:fallback,reason:fact.reason+'；AI细分类型 '+fact.kind+' 与原问题类别不一致，程序按原类别 '+finding.category+' 的普通档位匹配，未新增问题或改变程度'}:{...fact})
    if (frames && !frames.some(f => f.id === fact.frameId && f.targetId === finding.targetId)) throw Error('吸引力扣分帧与原问题部位不符')
  }
  return {...data,appealPenaltyFacts:matchedFacts}
}
export type AppealDeduction = { hardReject?:boolean; hardRuleCode?:string; originalSeverity?:PenaltySeverity; kind?: AppealPenaltyKind; severity?: PenaltySeverity; code: AppealPenaltyCode; label: string; points: number; findingIds: string[]; groupIds: string[]; frameIds: string[]; reason: string; certainty?:'confirmed'|'strong_suspicion'; outlineGroupId?:string; source: 'image_observation' | 'local_resource' }
export type AppealExclusion = { findingId: string; frameId: string; reason: string }
export type AppealScoreBreakdown = {
  version: typeof appealFormulaVersion; source: 'evidence_formula'; dimensionSource: 'existing_ai_dimensions';
  dimensions: Array<{ key: AppealDimension; label: string; value: number; weight: number; contribution: number; reason: string; frameIds: string[] }>;
  evidenceFrames: InspectionFrame[]; weightedBase: number; baseMultiplier: number; scaledBase: number;
  colorAdjustment: { value: number; reason: string; source: 'local_resource'; designSupported: boolean | null };
  deductions: AppealDeduction[]; excluded: AppealExclusion[]; totalPenalty: number; unclampedScore: number; finalScore: number;
}
const clean = (n: number) => Math.round(n * 1e12) / 1e12
/** Called only for NEW completed evaluations. Never derive or overwrite a historical result on read. */
export function calculateEvidenceAppeal(input: {
  raw: unknown; findings: OpenFinding[]; assessment: DecisionAssessment; context: PolicyContext;
  frames: InspectionFrame[]; targets: LocalInspectionEvidence[]; outlineObservations?:OutlineObservation[];
}): AppealScoreBreakdown {
  const { findings, assessment, context, frames, targets } = input
  const outlines=(input.outlineObservations??[]).flatMap(o=>readOutlineObservations([o],frames))
  if(new Set(outlines.map(o=>o.groupId)).size!==outlines.length)throw Error('附带描边记录未去重')
  const raw = validateAppealEvidence(input.raw, findings, frames.filter(f=>f.screenshot.status==='ready'))
  const globalFrameIds=frames.filter(f=>f.targetId==='whole-model'&&f.screenshot.status==='ready').map(f=>f.id)
  const dimensions=(Object.keys(appealWeights) as AppealDimension[]).map(key=>({key,label:dimensionNames[key],value:raw.dimensions[key],weight:appealWeights[key],contribution:clean(raw.dimensions[key]*appealWeights[key]),reason:'沿用现有五维评审值，不增加第二套AI评分；固定扣分明细在下方独立列出',frameIds:[...globalFrameIds]}))
  const weightedBase = clean(dimensions.reduce((sum, d) => sum + d.contribution, 0)), scaledBase = weightedBase
  const resources=context.materialResources
  const known=resources?.status==='ready' && resources.surfaceCount>0
  const resourceAdmission=materialAdmission(resources,context.asset.textureCount)
  const brokenColour=resourceAdmission.action==='reject'&&resourceAdmission.code==='broken_color_resource'
  const missing=Boolean(known && resources.uncoloredSurfaces===resources.surfaceCount && resources.colorTextureCount===0 && resources.explicitColorSurfaces===0 && resources.vertexColorSurfaces===0)
  const excluded: AppealExclusion[] = []
  const candidates: AppealDeduction[] = []
  for (const fact of raw.appealPenaltyFacts) {
    const f = findings.find(x => x.findingId === fact.findingId)!
    const a = assessment.findingAssessments.find(x => x.findingId === fact.findingId)
    const skip = (reason: string) => { excluded.push({ findingId:fact.findingId, frameId:fact.frameId, reason }) }
    if (!a) throw Error('扣分问题缺少分类依据')
    if(f.category===subjectDuplicationCategory){
      if(!isConfirmedSubjectDuplication(f.subjectComposition)){skip('主体重复缺少跨视角确认，不扣固定分');continue}
      if(f.subjectComposition!.evidence.some(e=>!frames.some(frame=>frame.id==='global-'+e.view&&frame.targetId==='whole-model'&&frame.screenshot.status==='ready'&&frame.screenshot.detail)))throw Error('主体重复缺少第二张实际模型证据图')
    }
    const invalidExemption=assessment.assessmentConflicts?.some(c=>c.findingId===f.findingId&&c.code==='invalid_low_poly_exemption')
    if (f.status !== 'confirmed' || (!['defect','acceptable_cosmetic'].includes(a.disposition)&&!invalidExemption) || a.confidence < .8) { skip('未确认、设计/低模豁免或证据不足，不固定扣分'); continue }
    const frame = frames.find(x => x.id === fact.frameId && x.targetId === f.targetId)
    if (!frame || frame.screenshot.status !== 'ready' || !frame.screenshot[f.comparison]) throw Error('固定扣分缺少已保存的实际观察通道')
    if ((missing||brokenColour) && ['texture_missing','texture_placeholder'].includes(f.category)) { skip('本地颜色资源硬拒绝统一扣0.4一次，不叠加同一资源缺失的图像扣分'); continue }
    if (fact.kind==='none') {skip('设计意图尚不确定，没有已确认损伤类型，不扣固定分');continue}
    let kind=fact.kind as AppealPenaltyKind
    let matchReason=''
    const fallback=(reason:string)=>{const base=defaultPenaltyKind(f.category);if(!base)throw Error('缺少已确认问题的普通扣分类型');kind=base;matchReason=reason}
    if (kind==='key_texture_damage' && a.importance!=='critical') fallback('未证实关键部位，按原问题普通类型计分')
    if (kind==='missing_texture_regions' && a.importance!=='critical') fallback('未证实关键部位，按普通局部贴图缺失计分')
    if (kind==='face_blur' && !targets.some(t=>t.id===f.targetId&&t.kind==='face')) fallback('未提供面部目标，按原问题普通类型计分')
    if (kind==='front_large_blur' && a.display!=='presentation') fallback('缺少正面整体展示依据，按普通模糊计分')
    let severity=f.impact as PenaltySeverity
    if (!['minor','moderate','major'].includes(severity)) throw Error('原始问题缺少有效扣分程度')
    if (severity==='major' && a.display==='extreme_closeup') {severity='moderate';matchReason+='；仅有极端放大证据，暂按一般档计分'}
    const conflict=assessment.assessmentConflicts?.some(c=>c.findingId===f.findingId)
    const hard=conflict?null:confirmedDamageRejection(f,a)
    if(hard){severity='major';matchReason+='；命中硬拒绝规则 '+hard.code+'：'+hard.reason}
    const outline=f.outlineGroupId?outlines.find(o=>o.groupId===f.outlineGroupId&&o.status==='confirmed'):undefined
    if(f.outlineGroupId&&!outline)throw Error('描边确认问题缺少对应观察证据')
    if(outline)severity='major'
    const rule=hard?hardRejectPenalty(kind):tieredPenalty(kind,severity)
    candidates.push({ ...rule, ...(outline?{outlineGroupId:outline.groupId,certainty:'confirmed' as const}:{}), kind, severity, originalSeverity:f.impact as PenaltySeverity, ...(hard?{hardReject:true,hardRuleCode:hard.code}:{}), findingIds:[fact.findingId], groupIds:[a.groupId], frameIds:outline ? [...new Set(outline.evidence.map(e=>e.frameId))] : f.category===subjectDuplicationCategory ? f.subjectComposition!.evidence.map(e=>'global-'+e.view) : [fact.frameId], reason:fact.reason+'；'+a.reason+'；原观察程度：'+f.impact+'；适用档位：'+severity+(matchReason?'；'+matchReason:''), source:'image_observation' })
  }
  for(const o of outlines){
    if(o.status==='confirmed')continue
    if(o.status!=='strong_suspicion'){excluded.push({findingId:'outline/'+o.groupId,frameId:o.evidence[0].frameId,reason:outlineStatusLabels[o.status]+'：只记录、不扣分，不独立触发人工审核。'+o.reason});continue}
    const kind=defaultPenaltyKind(o.category)!
    candidates.push({code:'outline_strong_suspicion_'+kind,label:'轮廓线残留：严重怀疑（未确认）',points:outlineSuspicionDeduction,kind,certainty:'strong_suspicion',outlineGroupId:o.groupId,findingIds:[],groupIds:['outline/'+o.groupId],frameIds:[...new Set(o.evidence.map(e=>e.frameId))],reason:'未确认；按用户约定固定扣0.03，不伪装成确认缺陷、不独立触发硬拒绝。'+o.region+'：'+o.reason,source:'image_observation'})
  }
  // A confirmed sheet-replication defect has one fixed business deduction,
  // even if its same-group copies were also described as floating or missing parts.
  const compositionGroups=new Set(candidates.filter(p=>p.kind===subjectDuplicationCategory).flatMap(p=>p.groupIds))
  for(let i=candidates.length-1;i>=0;i--){const p=candidates[i];if(p.kind!==subjectDuplicationCategory&&p.groupIds.some(id=>compositionGroups.has(id))){p.findingIds.forEach(findingId=>excluded.push({findingId,frameId:p.frameIds[0],reason:'同一设定图布局误生成已统一扣0.40，不重复计算副本或局部片段'}));candidates.splice(i,1)}}
  // Same physical defect is charged once, even when it has several views/categories.
  const perGroup = new Map<string, AppealDeduction>()
  for (const p of candidates) {
    const previous = perGroup.get(p.groupIds[0])
    if (!previous || p.points > previous.points) {
      if (previous) previous.findingIds.forEach((id,i) => excluded.push({findingId:id,frameId:previous.frameIds[i] ?? previous.frameIds[0],reason:'同一损伤组仅保留最大扣分，不重复扣'}))
      perGroup.set(p.groupIds[0], p)
    } else p.findingIds.forEach((id,i) => excluded.push({findingId:id,frameId:p.frameIds[i] ?? p.frameIds[0],reason:'同一损伤组仅保留最大扣分，不重复扣'}))
  }
  // Preserve one charge per problem family: use its highest observed tier, not one charge per tier.
  const perRule = new Map<string, AppealDeduction>()
  for (const p of perGroup.values()) {
    const key=p.kind ?? p.code, prior=perRule.get(key)
    if (!prior) perRule.set(key,{...p,findingIds:[...p.findingIds],groupIds:[...p.groupIds],frameIds:[...p.frameIds]})
    else {
      const highest=p.points>prior.points?p:prior
      perRule.set(key,{...highest,findingIds:[...prior.findingIds,...p.findingIds],groupIds:[...prior.groupIds,...p.groupIds],frameIds:[...prior.frameIds,...p.frameIds],reason:prior.reason+'；'+p.reason+'；同类问题全模型只扣最高档一次'})
    }
  }
  const resourceFacts=known ? `颜色贴图 ${resources.colorTextureCount} 个；显式纯色材质表面 ${resources.explicitColorSurfaces} 处；顶点色表面 ${resources.vertexColorSurfaces} 处；默认无色表面 ${resources.uncoloredSurfaces}/${resources.surfaceCount} 处` : '本地资源审计不可用'
  // Retained as a zero-valued field for saved-report compatibility. Missing colour is ONLY a deduction.
  const colorAdjustment={value:0,source:'local_resource' as const,designSupported:assessment.materialAssessment?.designSupported ?? null,reason:missing?'本地确认全部表面缺少有效颜色表达，固定扣0.4一次，详见扣分明细；没有第二笔资源修正扣分。'+resourceFacts:known?'正常颜色资源不加分；有效纯色材质或顶点色不因无图片贴图扣分。资源损坏、缺失UV和未核实状态仍交由材质准入规则判断。'+resourceFacts:'无法确认资源状态，本项不推断缺失、不扣0.4，交由材质准入规则处理。'}
  if (missing) perRule.set('no_texture',{code:'no_texture',...appealPenaltyRules.no_texture,findingIds:[],groupIds:[],frameIds:[],hardReject:true,hardRuleCode:'bare_default_surface',reason:'本地确认所有表面没有绑定颜色贴图、没有显式材质颜色、也没有顶点色，固定扣0.4一次；默认白模的原有硬拒绝条件仍独立生效。'+resourceFacts,source:'local_resource'})
  if (brokenColour && !missing) perRule.set('broken_color_resource',{code:'broken_color_resource',...appealPenaltyRules.broken_color_resource,findingIds:[],groupIds:[],frameIds:[],hardReject:true,hardRuleCode:'broken_color_resource',reason:resourceAdmission.reason+'；本地确认的资源硬拒绝，固定扣0.4一次。'+resourceFacts,source:'local_resource'})
  const deductions=[...perRule.values()]
  const cumulativeRule=confirmedCumulativeRejection(assessment,findings,new Set(candidates.flatMap(c=>c.findingIds)))
  if(cumulativeRule){
    const alreadyCharged=deductions.filter(d=>d.groupIds.some(id=>cumulativeRule.groupIds.includes(id))).reduce((sum,d)=>sum+d.points,0)
    const additional=clean(Math.max(0,minimumHardRejectDeduction-alreadyCharged))
    if(additional>0)deductions.push({code:'cumulative_damage_hard_reject',label:'累计损伤硬拒绝扣分补足',points:additional,hardReject:true,hardRuleCode:'confirmed_cumulative_damage',findingIds:cumulativeRule.findingIds,groupIds:cumulativeRule.groupIds,frameIds:cumulativeRule.findingIds.map(id=>findings.find(f=>f.findingId===id)!.frameId),source:'image_observation',reason:cumulativeRule.reason+'；参与损伤已扣'+clean(alreadyCharged)+'，累计硬拒绝最低扣'+minimumHardRejectDeduction+'，本项只补差额'+additional+'，不重复扣已有部分'})
  }
  const totalPenalty=clean(deductions.reduce((sum,d)=>sum+d.points,0)),unclampedScore=clean(scaledBase+colorAdjustment.value-totalPenalty)
  const usedFrames=new Set([...dimensions.flatMap(d=>d.frameIds),...deductions.flatMap(d=>d.frameIds),...outlines.flatMap(o=>o.evidence.map(e=>e.frameId))])
  const evidenceFrames=frames.filter(f=>usedFrames.has(f.id)).map(f=>({id:f.id,targetId:f.targetId,screenshot:{...f.screenshot}}))
  return {version:appealFormulaVersion,source:'evidence_formula',dimensionSource:'existing_ai_dimensions',dimensions,evidenceFrames,weightedBase,baseMultiplier:1,scaledBase,colorAdjustment,deductions,excluded,totalPenalty,unclampedScore,finalScore:Math.max(0,Math.min(1,unclampedScore))}
}
// Structural helper for consumers that only need the stored dimension list.
export function appealBaseDimensions(breakdown: AppealScoreBreakdown): GalleryDimensionScore[] { return breakdown.dimensions.map(({key,label,weight,value})=>({key,label,weight:weight*100,value})) }
