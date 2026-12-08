import type { InspectionTarget } from './localInspection.ts'
export const headInspectionVersion = '2026-11-05-head-object-v1'
const headTypes = ['exposed_face','occluded_face','enclosed_helmet','open_helmet','uncertain','no_face_design'] as const
export type HeadAssessment = {
  version?: string; subject: string; type: typeof headTypes[number]; reason: string; confidence: number
  evidence: Array<{view:string;observation:string}>
  faceTargetIndex: number; headgearTargetIndex: number
}
type HeadTarget = InspectionTarget & { inspectionClass:string; headAssessment?: HeadAssessment }
const views=['hero','front','left','right','back','detail','focus']
export const headAssessmentsSchema = {
  type:'array', maxItems:4, items:{type:'object',additionalProperties:false,
    required:['subject','type','reason','confidence','evidence','faceTargetIndex','headgearTargetIndex'],
    properties:{subject:{type:'string'},type:{type:'string',enum:[...headTypes]},reason:{type:'string'},confidence:{type:'number',minimum:0,maximum:1},
      evidence:{type:'array',minItems:1,maxItems:7,items:{type:'object',additionalProperties:false,required:['view','observation'],properties:{view:{type:'string',enum:views},observation:{type:'string'}}}},
      faceTargetIndex:{type:'integer',minimum:-1,maximum:3},headgearTargetIndex:{type:'integer',minimum:-1,maximum:3},
    },
  },
}
export const headInspectionInstructions = [
 '先识别头部实际可见对象，再安排检查；在headAssessments逐个记录主体、头部类型、实际模型视图证据和对应targets的零基下标。不根据角色标签、模型名或历史结果推断头部类型。没有头部/脸部的普通道具可返回空数组；角色须说明其实际头部。不要为满足数量而捏造。',
 'exposed_face是可见脸；occluded_face是存在脸但低头、背向、帽檐、头发、面罩或阴影遮住部分/全部；这两类都必须安排kind=face、inspectionClass=face，faceTargetIndex指向该目标，不能以难拍/看不清/被挡为no_face_design或enclosed_helmet。帽檐和遮住口鼻的半面罩不等于封闭头盔。',
 'enclosed_helmet仅用于图像明确显示刚性头盔/面甲封闭覆盖面部展示区域的对象；confidence至少0.80，证据写出封闭覆盖的实际结构而非只说没看到脸。必须安排kind=other、inspectionClass=headgear检查头盔/面甲外部形体、视缝、连接和表面，headgearTargetIndex指向它，faceTargetIndex=-1；不要寻找被封闭装甲完全覆盖的隐藏五官。faceAssessment允许为uncertain，因为盔甲里面有没有人脸并非外部检查对象。',
 'open_helmet是开放式头盔并有脸部展示区域：保留kind=face检查露出的脸，同时用kind=other、inspectionClass=headgear检查必要头盔结构，分别提供两个下标。不要把可见眼部、脸颊只当盔甲而漏检。',
 'uncertain表示无法辨别是封闭头盔还是遮挡的脸，必须保留kind=face的头部确认目标，不得豁免。应从已经提供的图中找真实定位，必要时沿用后续补拍机制确认；不能臆造机位或五官。no_face_design只用于明确无脸设计，需要置信度至少0.80和直接的模型视图依据，不适用于低头/背对/遮挡；仍检查该模型必要的身份/结构部位。',
 'faceTargetIndex、headgearTargetIndex是本次targets原数组的0起始下标，不需要的写-1；必须对应同一个subject且不得与另一主体共用。必检对象不能标not_applicable或minor_detail。能定位则visible并给准确locations；无法定位则unobservable并说明限制，不把它写成已检查通过。多个角色逐个区分头部，不用一个封闭头盔豁免其他人脸；优先安排这些必检对象，整个targets仍最多4项。',
].join('\n')
const text=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()
/** Validate object identity, explicit evidence and target association; never infer helmet from words. */
export function validateHeadAssessments(raw:unknown, targets:HeadTarget[], availableViews:string[], visual?:string, faceStatus?:string):HeadAssessment[]|undefined {
  if(raw===undefined)return undefined // Read older stored plans without rewriting them.
  if(!Array.isArray(raw)||raw.length>4)throw Error('头部对象识别记录无效')
  if(!raw.length&&(visual==='character'||faceStatus==='present'))throw Error('角色头部尚未识别，不能跳过脸部或头盔检查')
  const subjects=new Set<string>(),used=new Set<number>()
  const assessed=raw.map((value):HeadAssessment=>{
    const h=value as HeadAssessment
    if(!h||!text(h.subject)||subjects.has(h.subject)||!headTypes.includes(h.type)||!text(h.reason)||!Number.isFinite(h.confidence)||h.confidence<0||h.confidence>1||!Array.isArray(h.evidence)||!h.evidence.length||h.evidence.length>7||h.evidence.some(e=>!e||!availableViews.includes(e.view)||!views.includes(e.view)||!text(e.observation))||new Set(h.evidence.map(e=>e.view)).size!==h.evidence.length)throw Error('头部类型缺少明确的主体、真实视图证据或有效置信度')
    subjects.add(h.subject)
    for(const index of [h.faceTargetIndex,h.headgearTargetIndex])if(!Number.isInteger(index)||index< -1||index>=targets.length)throw Error('头部检查引用了不存在的目标下标')
    const requireTarget=(index:number,role:'face'|'headgear')=>{
      const t=targets[index]
      if(!t||t.kind!==(role==='face'?'face':'other')||t.inspectionClass!==role||t.applicability==='not_applicable'||!text(t.region)||!text(t.rationale))throw Error('头部识别与检查计划不一致：'+h.subject+'需要'+(role==='face'?'面部/遮挡头部':'头盔或面甲')+'检查目标')
      if(used.has(index))throw Error('不同头部检查对象不能共用同一目标')
      used.add(index)
      if(t.locations.some(l=>!availableViews.includes(l.view))||(t.applicability==='visible'&&!t.locations.length))throw Error('头部检查没有有效的已提供视图定位')
    }
    if(h.type==='enclosed_helmet'){
      if(h.confidence<.8||h.faceTargetIndex!==-1)throw Error('封闭头盔依据不足或检查对象冲突，不能豁免面部检查')
      requireTarget(h.headgearTargetIndex,'headgear')
    }else if(h.type==='no_face_design'){
      if(h.confidence<.8||h.faceTargetIndex!==-1||h.headgearTargetIndex!==-1)throw Error('无脸设计依据不足或头部检查目标冲突')
    }else{
      requireTarget(h.faceTargetIndex,'face')
      if(h.type==='open_helmet')requireTarget(h.headgearTargetIndex,'headgear')
      else if(h.headgearTargetIndex!==-1)throw Error('非头盔类型不能引用头盔检查目标')
      if(faceStatus==='absent')throw Error('面部状态与实际人脸/未决头部的检查计划不一致')
    }
    return {...h,version:headInspectionVersion}
  })
  if(faceStatus==='present'&&!assessed.some(h=>h.faceTargetIndex>=0))throw Error('已识别人脸却未安排对应人脸检查，不能以头盔或无脸设计替代')
  for(const h of assessed)for(const index of [h.faceTargetIndex,h.headgearTargetIndex])if(index>=0)targets[index].headAssessment=h
  return assessed
}
