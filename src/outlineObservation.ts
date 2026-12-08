import type { InspectionFrame, OpenFinding } from './autonomousReview.ts'
export const outlineReviewVersion='2026-11-06-incidental-outline-v1'
export const outlineSuspicionDeduction=.03
export type OutlineObservation={
 groupId:string; region:string; status:'uncertain'|'strong_suspicion'|'confirmed'|'cleared'
 category:'texture_projection_damage'|'texture_misalignment'|'texture_stretch'
 evidence:Array<{frameId:string;channel:'detail'|'baseColor'|'geometry'|'normalOnly'|'withoutNormal';observation:string}>
 reason:string
}
export const outlineStatusLabels={uncertain:'轻微怀疑／不确定',strong_suspicion:'严重怀疑（未确认）',confirmed:'已确认',cleared:'已排除'}
export const outlineObservationSchema={type:'array',maxItems:4,items:{type:'object',additionalProperties:false,required:['groupId','region','status','category','evidence','reason'],properties:{
 groupId:{type:'string'},region:{type:'string'},status:{type:'string',enum:['uncertain','strong_suspicion','confirmed','cleared']},category:{type:'string',enum:['texture_projection_damage','texture_misalignment','texture_stretch']},
 evidence:{type:'array',minItems:1,maxItems:8,items:{type:'object',additionalProperties:false,required:['frameId','channel','observation'],properties:{frameId:{type:'string'},channel:{type:'string',enum:['detail','baseColor','geometry','normalOnly','withoutNormal']},observation:{type:'string'}}}},reason:{type:'string'},
}}}
export const outlineObservationInstructions=[
 '附带观察异常轮廓线残留：全局与原有重点区域都可以利用已给照片检查，不先判定二次元风格。发现具体异常才填outlineObservations，无则[]；不必为完成此项寻找问题。仅看现有图片，不新增描边专属目标，不因描边单独移动、放大或补光。脸/手/必要结构的正常检查优先。',
 '识别的是额外假轮廓、明显双线、偏离实际结构的黑边、跨表面投射或拉伸；眉毛/睫毛/眼线/嘴线、缝线、装饰线、合理手绘光影不算。BaseColor有线而灰模无线本身不是缺陷，输入图也有同一条线不自动豁免三维上的错位。不要猜测未验证的Shader或几何根因。',
 'status=confirmed需要已有图足以说明线条不符合实际边界及其可见影响；strong_suspicion表示异常迹象具体且很强，但仍有未解决的替代解释，必须文字写明未确认与缺少什么；uncertain表示轻微怀疑或不确定，只标注；cleared表示既有疑点被当前证据排除。严重怀疑是确认程度，不等于损伤严重度。不要把疑点伪装成已确认。不要返回扣分数值。',
 'evidence逐张枚举本轮实际提供的frameId、通道和可见现象，全局图用global-hero等编号和detail通道。不需要框选、额外局部放大或追加图片；不得引用输入参考图或未给像素。groupId是同一物理问题的稳定标识，不因视角、通道或描述变化重新编号，优先沿用任务给出的既有outlineObservations。',
 '轮廓线残留只放outlineObservations，不再同时写进findings/globalFindings作为另一条贴图问题。同一疑点的新证据降级或排除应沿用groupId更新；未更新的条目不必重发。其他独立真实缺陷照常记录。',
 '全局targets每项inspectionPurpose标明primary_region（脸手等既有必要检查）、independent_issue（与轮廓残留无关的独立重要疑点）或outline_only（仅描边，程序会剔除）。局部followupPurpose标明none、primary_coverage、independent_issue或outline_only；只有原有关键覆盖/独立重要问题才可能补拍，outline_only和none不执行移动/补光。不要把描边疑点换名塞进独立问题。',
].join('\n')
const hasText=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()
export function readOutlineObservations(raw:unknown,frames:InspectionFrame[]):OutlineObservation[]{
 if(raw===undefined)return [] // Historical/legacy fixture compatibility; new schemas require the field.
 if(!Array.isArray(raw)||raw.length>4)throw Error('附带描边观察记录无效')
 const seen=new Set<string>()
 return raw.map(o=>{
  if(!o||!hasText(o.groupId)||o.groupId.length>160||seen.has(o.groupId)||!hasText(o.region)||!hasText(o.reason)||!Object.hasOwn(outlineStatusLabels,o.status)||!['texture_projection_damage','texture_misalignment','texture_stretch'].includes(o.category)||!Array.isArray(o.evidence)||!o.evidence.length||o.evidence.length>8)throw Error('描边观察缺少状态、位置、证据或去重标识')
  seen.add(o.groupId);const refs=new Set<string>()
  for(const e of o.evidence){const f=frames.find(f=>f.id===e?.frameId);const key=e?.frameId+'/'+e?.channel;if(!f||f.screenshot.status!=='ready'||!['detail','baseColor','geometry','normalOnly','withoutNormal'].includes(e.channel)||!f.screenshot[e.channel as 'detail']||!hasText(e.observation)||refs.has(key))throw Error('描边观察引用了未提供或重复的图片通道');refs.add(key)}
  return {...o,evidence:o.evidence.map((e:OutlineObservation['evidence'][number])=>({...e}))} as OutlineObservation
 })
}
export function mergeOutlineObservations(...sets:OutlineObservation[][]){const map=new Map<string,OutlineObservation>();for(const set of sets)for(const o of set)map.set(o.groupId,o);return [...map.values()]}
export function outlineFindings(observations:OutlineObservation[],frames:InspectionFrame[]):OpenFinding[]{
 return observations.filter(o=>o.status==='confirmed').map(o=>{const e=o.evidence[0],f=frames.find(f=>f.id===e.frameId);if(!f)throw Error('确认描边观察缺少原图');return {findingId:'outline/'+o.groupId,status:'confirmed',targetId:f.targetId,frameId:e.frameId,comparison:e.channel,category:o.category,dimension:'material',impact:'major',region:o.region,summary:'已确认贴图轮廓线残留：'+o.region,evidence:o.evidence.map(e=>e.frameId+'/'+e.channel+'：'+e.observation).join('；')+'；'+o.reason,outlineGroupId:o.groupId}})
}
export function outlineAllowsFollowup(purpose:unknown){if(purpose===undefined)return true;if(!['none','primary_coverage','independent_issue','outline_only'].includes(String(purpose)))throw Error('补拍目的类型无效');return purpose==='primary_coverage'||purpose==='independent_issue'}
