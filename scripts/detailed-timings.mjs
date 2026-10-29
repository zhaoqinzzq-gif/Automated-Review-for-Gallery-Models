import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'

export const heavyPhases = [
  {id:'camera_acquisition',stage:'visibility_review',label:'重点区域取景及首组照明准备'},
  {id:'local_observation',stage:'focused_observe',label:'重点区域质量观察与补拍'},
]
export const bucketLabels = {
  initial_preparation:'初始局部图、模型与程序机位准备',
  first_ai:'各部位第一轮 AI 接口请求',
  followup_ai:'各部位后续 AI 接口请求',
  camera_move:'相机调整、索引重建与重渲染尝试',
  first_lighting:'首部位检查照明与阶段收尾',
  region_transition:'部位切换、照明及数据准备',
  bookkeeping:'请求组装、响应校验与流程衔接',
}
const channels=['detail','baseColor','geometry','normalOnly','withoutNormal']
const sum=items=>items.reduce((total,item)=>total+item.seconds,0)
const near=(left,right)=>Math.abs(left-right)<.00001
const rawTarget=body=>body.target?.id??body.visibilityInput?.targetId
function imageFacts(body){
  const sets=body.stage==='visibility_review'?[body.visibilityInput?.current,body.visibilityInput?.previous].filter(Boolean):(body.frames??[]).map(frame=>frame.screenshot)
  const images=sets.flatMap(set=>channels.filter(channel=>typeof set?.[channel]==='string'&&set[channel].startsWith('data:image/')).map(channel=>({channel,value:set[channel]})))
  return {imageCount:images.length,imageBytes:images.reduce((total,image)=>total+Buffer.byteLength(image.value,'utf8'),0),channels:[...new Set(images.map(image=>image.channel))]}
}
function localSubsteps(startMs,endMs,progress,parentKind){
  if(parentKind!=='camera_move'&&parentKind!=='initial_preparation')return []
  const marks=progress.filter(event=>event.elapsedMs>startMs&&event.elapsedMs<endMs)
  const index=marks.find(event=>event.message.startsWith('建立网格空间索引'))
  const operation=index?marks.find(event=>event.elapsedMs>=index.elapsedMs&&(/^(调整观察机位|计算关键区域完整观察机位)：/.test(event.message))):undefined
  if(!index||!operation)return []
  const next=marks.find(event=>event.elapsedMs>=operation.elapsedMs&&/^(确认观察目标|重点自主观察)：/.test(event.message))
  const cuts=[{time:startMs,label:parentKind==='initial_preparation'?'初始局部图、模型加载及前置准备（合计）':'上轮结果处理及模型、材质准备（合计）'},
    {time:index.elapsedMs,label:'空间索引构建进度区间'},
    {time:operation.elapsedMs,label:parentKind==='initial_preparation'?'候选机位计算与初始局部渲染（合计）':'相机移动、遮挡校验、多通道渲染尝试及清理（合计）'},
    ...(next?[{time:next.elapsedMs,label:'请求组装与衔接'}]:[]),{time:endMs,label:''}]
  return cuts.slice(0,-1).map((cut,index)=>({label:cut.label,startMs:cut.time,endMs:cuts[index+1].time,seconds:(cuts[index+1].time-cut.time)/1000,evidence:'进度边界重建，未独立计量各内部函数'})).filter(item=>item.seconds>0)
}
export function splitHeavyPhase(segment,requests,progress){
  const intervals=[]
  const sorted=[...requests].sort((left,right)=>left.startMs-right.startMs)
  const start=segment.startMs,end=segment.endMs
  let cursor=start,previous
  const addGap=(gapStart,gapEnd,next)=>{
    if(gapEnd<=gapStart)return
    const marks=progress.filter(event=>event.elapsedMs>=gapStart&&event.elapsedMs<gapEnd)
    let bucket='bookkeeping',region='共享/衔接',target
    if(segment.phase==='camera_acquisition'&&!previous){bucket='initial_preparation';region='全部候选区域'}
    else if(previous?.action==='move'||marks.some(event=>event.message.startsWith('调整观察机位：'))){bucket='camera_move';target=previous?.target;region=previous?.region??'局部机位'}
    else if(segment.phase==='camera_acquisition'&&!next){bucket='first_lighting';region='首个质量观察区域'}
    else if(segment.phase==='local_observation'&&previous&&next&&previous.target!==next.target){bucket='region_transition';target=next.target;region=next.region}
    intervals.push({kind:'local_interval',bucket,region,target,startMs:gapStart,endMs:gapEnd,seconds:(gapEnd-gapStart)/1000,evidence:'由相邻请求及进度边界重建，含渲染、校验、数据处理等；不是纯 GPU 时间',substeps:localSubsteps(gapStart,gapEnd,progress,bucket)})
  }
  for(const request of sorted){
    assert.ok(Number.isFinite(request.startMs)&&Number.isFinite(request.endMs),'缺少请求时间边界')
    assert.ok(request.startMs>=cursor-.001&&request.endMs<=end+.001,'请求时间重叠或超出阶段')
    assert.ok(request.endMs>=request.startMs)
    addGap(cursor,request.startMs,request)
    intervals.push({...request,kind:'ai_request',bucket:request.round===1?'first_ai':'followup_ai',evidence:'客户端 fetch 开始至完整 JSON 读取结束；含网络与后端服务，内部未细分'})
    cursor=request.endMs;previous=request
  }
  addGap(cursor,end)
  const buckets=Object.entries(bucketLabels).map(([id,label])=>({id,label,seconds:sum(intervals.filter(item=>item.bucket===id)),count:intervals.filter(item=>item.bucket===id).length}))
  assert.ok(near(sum(intervals),segment.seconds),'阶段细项之和不等于原阶段')
  assert.ok(near(sum(buckets),segment.seconds),'阶段分类和不等于原阶段')
  let position=start
  for(const interval of intervals){assert.ok(Math.abs(interval.startMs-position)<.001);position=interval.endMs;if(interval.substeps?.length)assert.ok(near(sum(interval.substeps),interval.seconds))}
  assert.ok(Math.abs(position-end)<.001)
  const apiSeconds=sum(sorted)
  return {...segment,apiSeconds,otherSeconds:segment.seconds-apiSeconds,apiPercent:segment.seconds?apiSeconds/segment.seconds*100:0,buckets,intervals,requests:sorted}
}
export async function loadDetailedTimings(directory){
  const summary=JSON.parse(await readFile(directory+'/summary.json','utf8'))
  const files=await readdir(directory)
  const models=[]
  for(const model of summary){
    const raw=JSON.parse(await readFile(directory+'/'+model.prefix+'-result.json','utf8'))
    const timing=JSON.parse(await readFile(directory+'/'+model.prefix+'-timings.json','utf8'))
    const events=(await readFile(directory+'/'+model.prefix+'-events.jsonl','utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)).sort((left,right)=>left.elapsedMs-right.elapsedMs)
    const progress=events.filter(event=>event.kind==='progress')
    const requestFiles=files.filter(file=>new RegExp('^'+model.prefix+'-request-\\d+\\.json$').test(file)).sort((left,right)=>Number(left.match(/-(\d+)\.json$/)[1])-Number(right.match(/-(\d+)\.json$/)[1]))
    assert.equal(requestFiles.length,timing.requests.length,'原请求文件与计时记录数量不一致：'+model.prefix)
    const rounds=new Map(),calls=[]
    for(const[index,request]of timing.requests.entries()){
      const filename=requestFiles[index]
      const body=JSON.parse(await readFile(directory+'/'+filename,'utf8'))
      const response=JSON.parse(await readFile(directory+'/'+filename.replace('-request-','-response-'),'utf8'))
      assert.equal(request.stage,body.stage)
      assert.equal(request.target,rawTarget(body))
      assert.equal(request.status,response.status)
      if(!heavyPhases.some(phase=>phase.stage===request.stage))continue
      const counter=request.stage+'/'+request.target;const round=(rounds.get(counter)??0)+1;rounds.set(counter,round)
      const target=raw.result.evaluation.localReview.targets.find(item=>item.id===request.target)
      const trace=raw.result.evaluation.autonomousReview.observations.find(item=>item.targetId===request.target)
      const payload=response.payload
      const move=payload.visibility?.action==='move'||!!payload.result?.nextView?.length
      const executionError=request.stage==='visibility_review'?target?.visibilityReview?.steps[round-1]?.executionError:trace?.steps[round-1]?.executionError
      const action=request.error||!payload.ok?'error':move?'move':'finish'
      const label=action==='error'?'接口失败':request.stage==='visibility_review'?payload.visibility?.visibility==='sufficient'?'已看清':move?'请求调整机位':'仍有遮挡/停止取景':move?'请求补拍':'本区域观察结束'
      const detail=request.stage==='visibility_review'?payload.visibility?.outcomeReason:payload.result?.analysis
      calls.push({...request,number:Number(filename.match(/-(\d+)\.json$/)[1]),round,region:target?.region??request.target,...imageFacts(body),requestFile:filename,responseFile:filename.replace('-request-','-response-'),action,label,detail,executionError,requestedMoveReason:payload.visibility?.adjustment?.[0]?.reason??payload.result?.nextView?.[0]?.reason})
    }
    const phases=heavyPhases.map(phase=>{
      const segment=timing.segments.find(segment=>segment.phase===phase.id)
      assert.ok(segment,'缺少阶段 '+phase.id)
      const split=splitHeavyPhase(segment,calls.filter(call=>call.stage===phase.stage),progress)
      const targets=raw.result.evaluation.localReview.targets.filter(target=>target.applicability!=='not_applicable')
      const regions=targets.map(target=>{
        const requests=split.requests.filter(request=>request.target===target.id)
        return {id:target.id,region:target.region,apiSeconds:sum(requests),calls:requests.length,roundSeconds:requests.map(request=>request.seconds),imageCounts:requests.map(request=>request.imageCount),visibility:target.visibilityReview?.status??'unknown',qualityStatus:raw.result.evaluation.autonomousReview.observations.find(trace=>trace.targetId===target.id)?.status??'unknown',noCallReason:requests.length?'':'未取得有效定位或未进入本阶段，0次请求不代表通过'}
      })
      return {...split,regions}
    })
    models.push({projectId:model.projectId,prefix:model.prefix,totalSeconds:model.totalSeconds,startedAt:timing.startedAt,phases})
  }
  const allPhases=models.flatMap(model=>model.phases)
  const requests=models.flatMap(model=>model.phases.flatMap(phase=>phase.requests.map(request=>({...request,prefix:model.prefix,projectId:model.projectId,phase:phase.phase,phaseLabel:phase.label}))))
  return {generatedAt:new Date().toISOString(),source:'已保存的2026-10-14真实运行记录；未重跑AI',limitations:['API请求期间包含上传、网络、后端等待/处理及完整响应读取，不能当作纯模型推理时间。','原后端没有记录每次上游尝试的独立时间，不能把320秒直接解释为300秒超时加20秒重试。','本地区间由进度和请求边界重建；模型解析、索引、射线、GPU渲染、图片编码等没有独立函数级计时。','图片数量来自客户端请求，不含服务端追加的主输入图；仅用于描述负载，不能单凭数量解释耗时。'],models,aggregate:{seconds:sum(allPhases),apiSeconds:allPhases.reduce((total,phase)=>total+phase.apiSeconds,0),otherSeconds:allPhases.reduce((total,phase)=>total+phase.otherSeconds,0),requestCount:requests.length},slowestRequests:[...requests].sort((left,right)=>right.seconds-left.seconds).slice(0,12)}
}
