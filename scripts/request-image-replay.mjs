import assert from 'node:assert/strict'
import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'

export const replayStageLabels = {focused_plan:'全局观察与重点分流',visibility_review:'重点区域取景',focused_observe:'重点区域质量观察与补拍',score:'汇总评分',efficient_observe:'重点区域联合取景与观察'}
export const replayChannelLabels = {detail:'材质成品',baseColor:'无光照颜色',geometry:'几何灰模（无颜色 / 无法线贴图）',withoutNormal:'关闭法线的材质',normalOnly:'灰色保留法线贴图'}
const channelOrder = ['detail','baseColor','geometry','withoutNormal','normalOnly']
export function requestImageGroups(body) {
  if(body.stage==='visibility_review') {
    const input=body.visibilityInput
    assert.ok(input?.current,'Missing visibility current frame')
    return [['previous',input.previous],['current',input.current]].filter(([,screenshot])=>screenshot).map(([role,screenshot])=>({
      id:role==='current'?input.frameId:input.steps?.at(-1)?.frameId??'previous',
      title:role==='previous'?'上一机位（供前后比较）':'当前机位（本轮确认是否看清）',
      role,lighting:'未随可见性请求记录',
      images:['detail','geometry'].filter(channel=>screenshot[channel]).map(channel=>({channel,label:replayChannelLabels[channel],dataUrl:screenshot[channel]})),
    }))
  }
  if(body.stage==='efficient_observe') {
    const groups=requestImageGroups({...body,stage:'focused_observe'});const seen=new Set();
    for(const group of groups)group.images=group.images.filter(image=>{if(seen.has(image.dataUrl))return false;seen.add(image.dataUrl);return true});
    return groups.filter(group=>group.images.length)
  }
  if(body.stage==='focused_observe') return (body.frames??[]).map(frame=>({id:frame.id,title:frame.id,role:'inspection-frame',lighting:frame.screenshot.lighting==='inspection'?'检查照明':'普通展示照明',camera:frame.screenshot.camera,
    images:channelOrder.filter(channel=>frame.screenshot[channel]).map(channel=>({channel,label:replayChannelLabels[channel],dataUrl:frame.screenshot[channel]})),
  }))
  if(['focused_plan','score'].includes(body.stage)) return (body.images??[]).map(image=>({id:'global-'+image.view,title:({hero:'主视图',front:'正面',left:'左侧',right:'右侧',back:'背面',detail:'全局细节视图',focus:'全局重点视图'})[image.view]??image.view,role:'global',lighting:'普通展示照明',images:[{channel:'detail',label:replayChannelLabels.detail,dataUrl:image.imageDataUrl}]}))
  throw new Error('Unsupported recorded stage: '+body.stage)
}
function decodeImage(source) {
  const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(source)
  assert.ok(match,'Invalid archived image')
  const bytes=Buffer.from(match[2],'base64')
  assert.ok(bytes.length>0)
  return {bytes,extension:match[1]==='jpeg'?'jpg':match[1],hash:createHash('sha256').update(bytes).digest('hex')}
}
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));return value}
export async function buildReplayData(directory) {
  const sourceModels=JSON.parse(await readFile(path.join(directory,'summary.json'),'utf8'))
  const filenames=await readdir(directory)
  const assetFolder=path.join(directory,'request-images','assets')
  await mkdir(assetFolder,{recursive:true})
  const written=new Set(),models=[]
  let recordedOccurrences=0,referenceOccurrences=0
  const saveImage=async(bytes,extension,hash)=>{if(!written.has(hash)){await writeFile(path.join(assetFolder,hash+'.'+extension),bytes);written.add(hash)}return 'assets/'+hash+'.'+extension}
  for(const model of sourceModels){
    const result=JSON.parse(await readFile(path.join(directory,model.prefix+'-result.json'),'utf8'))
    const timings=JSON.parse(await readFile(path.join(directory,model.prefix+'-timings.json'),'utf8'))
    const files=filenames.filter(file=>new RegExp('^'+model.prefix+'-request-\\d+\\.json$').test(file)).sort((left,right)=>Number(left.match(/-(\d+)\.json$/)[1])-Number(right.match(/-(\d+)\.json$/)[1]))
    assert.equal(files.length,timings.requests.length,'Request count mismatch')
    const seenImages=new Map(),seenCameras=new Map(),rounds=new Map(),calls=[]
    for(const[fileIndex,file]of files.entries()){
      const number=Number(file.match(/-(\d+)\.json$/)[1])
      const body=JSON.parse(await readFile(path.join(directory,file),'utf8'))
      const response=JSON.parse(await readFile(path.join(directory,file.replace('-request-','-response-')),'utf8'))
      const timing=timings.requests[fileIndex]
      assert.equal(body.stage,timing.stage)
      const targetId=body.visibilityInput?.targetId??body.target?.id??'whole-model'
      assert.equal(targetId==='whole-model'?undefined:targetId,timing.target)
      const key=body.stage+'/'+targetId
      const round=(rounds.get(key)??0)+1;rounds.set(key,round)
      const target=result.result.evaluation.localReview?.targets.find(target=>target.id===targetId)
      const trace=result.result.evaluation.autonomousReview?.observations.find(trace=>trace.targetId===targetId)
      const groups=requestImageGroups(body)
      let withinRequest=0,newImages=0,resentImages=0
      for(const[groupIndex,group]of groups.entries()){
        if(group.camera){
          const cameraKey=JSON.stringify(canonical(group.camera))
          const prior=seenCameras.get(cameraKey)
          group.cameraRelation=prior?(prior.request===number?'与本轮第'+prior.group+'组是同一机位（可为不同照明）':'与请求 #'+prior.request+' 中的机位相同'):'该相机参数首次出现在已保存的质量观察输入中'
          if(!prior)seenCameras.set(cameraKey,{request:number,group:groupIndex+1})
        }
        for(const image of group.images){
          const decoded=decodeImage(image.dataUrl)
          image.path=await saveImage(decoded.bytes,decoded.extension,decoded.hash)
          image.sha256=decoded.hash;image.byteLength=decoded.bytes.length;image.order=++withinRequest
          const prior=seenImages.get(decoded.hash)
          image.seen=prior?(prior.request===number?'same-request':'prior-request'):'new-recorded-image'
          image.firstSeen=prior??{request:number,order:image.order,group:group.id,channel:image.channel}
          if(prior)resentImages++;else{newImages++;seenImages.set(decoded.hash,image.firstSeen)}
          delete image.dataUrl
          recordedOccurrences++
        }
      }
      const referenceInfo=response.payload?.reference??result.result.evaluation.referenceImage
      let reference
      if(body.stage!=='visibility_review'&&referenceInfo?.status==='available'&&referenceInfo.file){
        assert.ok(/^input-images\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(referenceInfo.file),'Unexpected reference image path')
        const bytes=await readFile(path.join(process.cwd(),'public','models',referenceInfo.file))
        const hash=createHash('sha256').update(bytes).digest('hex')
        assert.equal(hash,referenceInfo.digest,'Reference no longer matches recorded digest')
        const extension=path.extname(referenceInfo.file).slice(1)
        reference={path:await saveImage(bytes,extension,hash),sha256:hash,byteLength:bytes.length,provenance:response.payload?.reference?'该次响应记录的参考图摘要，与本地文件SHA-256一致':'该次失败响应没有参考图摘要；按模型最终参考图记录及后端代码还原',verifiedPerResponse:!!response.payload?.reference,notEmbeddedInArchivedRequest:true}
        referenceOccurrences++
      }
      const visibility=response.payload?.visibility
      const observed=response.payload?.result
      const move=visibility?.action==='move'?visibility.adjustment?.[0]:observed?.nextView?.[0]
      const executionError=body.stage==='visibility_review'?target?.visibilityReview?.steps[round-1]?.executionError:trace?.steps[round-1]?.executionError
      const previousMove=body.stage==='visibility_review'?body.visibilityInput.steps?.at(-1):body.history?.at(-1)
      const why=body.stage==='efficient_observe'?(round===1?'同轮核查关键覆盖和质量；可以直接结束或为重要证据缺口补拍。':'只为上轮具体缺口提供新图及必要历史对照，已确认问题持续保留。'):body.stage==='visibility_review'?(round===1?'先判断该部位当前机位是否可读。':previousMove?.executionError?'上次移动未完成，复看现有机位并决定下一步。':'比较上轮与当前机位，确认上次希望露出的部分是否真的露出。'):body.stage==='focused_observe'?(round===1?'开始判断该部位质量，同时比较成品、颜色、几何及可用法线通道。':previousMove?.executionError?'补拍动作未完成；旧图和执行失败记录继续传入，不能当作新视角证据。':'复看历史通道与补拍结果，确认具体疑点，或在预算内继续观察。'):body.stage==='focused_plan'?'全局观察并选择需要近检的重点区域。':'汇总已记录问题与全局视图，给出最终评分；不是重新寻找所有问题。'
      const inputContext=body.stage==='efficient_observe'?{target:body.target,remaining:body.remaining,history:body.history,coverage:body.coverage,findings:body.findings,telemetry:response.payload?.telemetry}:body.stage==='visibility_review'?{goal:body.visibilityInput.goal,remaining:body.visibilityInput.remaining,previousFeedback:body.visibilityInput.steps,computedView:body.visibilityInput.computedView}:body.stage==='focused_observe'?{target:body.target,remaining:body.remaining,history:body.history}:body.stage==='score'?{findings:body.findings,traces:body.traces}:{visual:body.visual}
      calls.push({number,anchor:'request-'+number,stage:body.stage,stageLabel:replayStageLabels[body.stage],targetId,region:target?.region??body.target?.region??body.visibilityInput?.region??'整体模型',round,seconds:timing.seconds,status:response.status,error:response.payload?.error,groups,recordedImageCount:withinRequest,newImageCount:newImages,resentImageCount:resentImages,reference,why,previousReason:previousMove?.expectedReveal??previousMove?.nextView?.reason,nextReason:visibility?.expectedReveal??move?.reason,action:visibility?.action??(move?'move':'finish'),executionError,analysis:visibility?.outcomeReason??observed?.analysis??observed?.summary,missing:visibility?.missing??observed?.coverage?.filter(part=>['occluded','unreadable'].includes(part.state)).map(part=>part.part+'：'+part.evidence).join('；'),findings:observed?.findings??observed?.globalFindings,inputContext,requestFile:file,responseFile:file.replace('-request-','-response-'),model:body.model})
    }
    models.push({prefix:model.prefix,projectId:model.projectId,totalSeconds:model.totalSeconds,requestCount:calls.length,stageCounts:Object.fromEntries(Object.keys(replayStageLabels).map(stage=>[stage,calls.filter(call=>call.stage===stage).length])),calls})
  }
  return {generatedAt:new Date().toISOString(),sourceDirectory:directory,mode:'offline-replay',models,counts:{requests:models.reduce((sum,model)=>sum+model.calls.length,0),recordedImageOccurrences:recordedOccurrences,referenceOccurrences,uniqueExtractedAssets:written.size},notes:['每个模型渲染图从原请求的data URL解码导出，未重渲染、未裁剪或改变像素。','旧版保留重复输入；精简版按后端相同逻辑去除同一请求内完全相同的图像，别名保留在原请求数据中。磁盘另按SHA-256去重。','主输入参考图不在客户端请求内嵌图中，按每次响应或最终结果中的文件摘要还原，并明确标为后端追加参考。','这里统计的是Demo客户端请求；上游内部重试没有单独记录，不计作已知额外轮次。','回放显示发送给接口的内容，不保证失败/被拦截请求里的图片已被AI完整读取。']}
}
