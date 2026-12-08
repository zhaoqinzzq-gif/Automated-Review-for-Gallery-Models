export const subjectCompositionVersion = '2026-11-05-subject-composition-v1'
export const subjectDuplicationCategory = 'multiview_subject_duplication' as const
export const subjectCompositionInstructions = [
 '在现有全局观察中同时检查资产的主体组成，将事实填写在 subjectComposition。不要根据文件名、编号或已有分数猜测。',
 '每张标注为模型视角的图，是同一个3D资产在该机位的一张渲染；hero/front/left/right/back是分别拍摄的照片，不能把不同照片里的同一物体加起来算多个主体。输入参考图单独标注，不是模型证据。',
 'multiview_duplication 指同一资产里同时存在同一主体的多个副本，朝向/比例/局部残片组成正面、侧面、背面等设定图式排版，而非有实际组成意义的一个主体或场景。仅因物件多、网格多、悬空、整齐排列或参考图有多视图，不得确认。',
 '确认该问题须在至少两个不同模型全局视角看到这些副本同时存在，说明同一主体的识别依据、布局特点和排除正常组合的理由。参考图重复视角可辅助解释；参考图也这样排版不豁免已经确认的布局误生成。看不清或无法排除正常设计时用uncertain，不猜数量或原因。',
 '不同种类武器组成的套装、不同节日物件组成的集合、不同角色的组合、场景/棋子/雕塑可以是intentional_collection，不因多主体一律判错。同类物件的真实款式差别、左右成对或合理阵列也不是同一主体的多视图误生成。',
 'state可为single_subject、intentional_collection、multiview_duplication、uncertain。sameSceneCopies指同一模型场景内多个副本；sameIdentity指副本有相同主体身份；sheetLayout指构图表达同一主体不同视角/细节；intentionalCollection指有证据支持合理套装或组合。evidence只引用实际给出的模型视角，逐张写看到的事实；referenceRelation说明参考图支持或限制，不把参考图当模型证据。confidence只表示此项判断的证据置信度。',
 '这一组成问题只填subjectComposition，globalFindings不重复列它；程序依据事实生成单独问题。其他独立的贴图、几何或结构问题照常记录。不要提供扣分值。',
].join('\n')
export type SubjectComposition = {
 version?: string
 state: 'single_subject' | 'intentional_collection' | 'multiview_duplication' | 'uncertain'
 sameSceneCopies: boolean; sameIdentity: boolean; sheetLayout: boolean; intentionalCollection: boolean
 evidence: Array<{ view: string; observation: string }>
 referenceRelation: string; reason: string; confidence: number
}
const views = ['hero','front','left','right','back']
export const subjectCompositionSchema = {
 type:'object', additionalProperties:false,
 required:['state','sameSceneCopies','sameIdentity','sheetLayout','intentionalCollection','evidence','referenceRelation','reason','confidence'],
 properties:{
  state:{type:'string',enum:['single_subject','intentional_collection','multiview_duplication','uncertain']},
  sameSceneCopies:{type:'boolean'},sameIdentity:{type:'boolean'},sheetLayout:{type:'boolean'},intentionalCollection:{type:'boolean'},
  evidence:{type:'array',maxItems:5,items:{type:'object',additionalProperties:false,required:['view','observation'],properties:{view:{type:'string',enum:views},observation:{type:'string'}}}},
  referenceRelation:{type:'string'},reason:{type:'string'},confidence:{type:'number',minimum:0,maximum:1},
 }
}
export function isConfirmedSubjectDuplication(value: SubjectComposition | undefined) {
 return !!value && value.state==='multiview_duplication' && value.sameSceneCopies===true && value.sameIdentity===true && value.sheetLayout===true && value.intentionalCollection===false && value.confidence>=.8 && value.confidence<=1 && Number.isFinite(value.confidence) && Array.isArray(value.evidence) && value.evidence.every(e=>e&&views.includes(e.view)&&typeof e.observation==='string'&&!!e.observation.trim()) && new Set(value.evidence.map(e=>e.view)).size>=2
}
export function readSubjectComposition(raw: SubjectComposition | undefined, availableViews: string[]): SubjectComposition | undefined {
 if(raw===undefined)return undefined // Previous saved/legacy responses remain readable.
 if(!raw||!['single_subject','intentional_collection','multiview_duplication','uncertain'].includes(raw.state)||!['sameSceneCopies','sameIdentity','sheetLayout','intentionalCollection'].every(k=>typeof raw[k as keyof SubjectComposition]==='boolean')||typeof raw.reason!=='string'||!raw.reason.trim()||typeof raw.referenceRelation!=='string'||!Number.isFinite(raw.confidence)||raw.confidence<0||raw.confidence>1||!Array.isArray(raw.evidence)||raw.evidence.length>5)throw Error('主体组成观察字段不完整')
 if(raw.evidence.some(e=>!e||!views.includes(e.view)||!availableViews.includes(e.view)||typeof e.observation!=='string'||!e.observation.trim())||new Set(raw.evidence.map(e=>e.view)).size!==raw.evidence.length)throw Error('主体组成引用了无效或重复的模型视角')
 const value={...raw,version:subjectCompositionVersion}
 if(value.state==='multiview_duplication'&&!isConfirmedSubjectDuplication(value))return {...value,state:'uncertain',reason:'主体重复尚未满足两张真实模型视图及明确事实的确认条件；'+value.reason}
 return value
}
