import { useEffect, useRef, useState } from 'react'
import { WorkspaceDialog } from './WorkspaceControls'
import { modelStorageRequest, storageBytes, type ModelStoragePlan, type ModelStorageStatus } from './modelStorageApi'

export function ModelStorageSettings({open,onClose,taskBusy,onChanging,onChanged}:{open:boolean;onClose:()=>void;taskBusy:boolean;onChanging:(busy:boolean)=>void;onChanged:()=>Promise<void>}){
  const [state,setState]=useState<ModelStorageStatus|null>(null)
  const [directory,setDirectory]=useState('')
  const [plan,setPlan]=useState<ModelStoragePlan|null>(null)
  const [pending,setPending]=useState(false)
  const [choosing,setChoosing]=useState(false)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(false)
  const [finished,setFinished]=useState(false)
  const applied=useRef<string|undefined>(undefined)
  const refreshRef=useRef<()=>Promise<void>>(async()=>{})
  const changeRef=useRef(onChanged);changeRef.current=onChanged
  const changingRef=useRef(onChanging);changingRef.current=onChanging
  const job=state?.job
  const migrating=job?.status==='copying'||job?.status==='verifying'
  const disabled=taskBusy||pending||choosing||Boolean(state?.busy)||loading
  useEffect(()=>{
    if(!open)return
    let disposed=false,inFlight=false
    setError('');setPlan(null);setDirectory('');setFinished(false);setLoading(true)
    const refresh=async()=>{
      if(inFlight)return
      inFlight=true
      try{
        const next=await modelStorageRequest<ModelStorageStatus>('status')
        if(disposed)return
        setState(next)
        const running=next.job?.status==='copying'||next.job?.status==='verifying'
        changingRef.current(running)
        if(running&&next.job)applied.current=next.job.id
        if(next.job?.status==='complete'&&applied.current===next.job.id){applied.current=undefined;setFinished(true);await changeRef.current()}
        if(next.job?.status==='error')setError(next.job.message)
      }catch(failure){if(!disposed)setError(failure instanceof Error?failure.message:'无法读取存储设置。')}
      finally{inFlight=false;if(!disposed)setLoading(false)}
    }
    refreshRef.current=refresh;void refresh()
    const timer=setInterval(()=>void refresh(),1500)
    return()=>{disposed=true;clearInterval(timer);refreshRef.current=async()=>{}}
  },[open])
  async function choose(){
    setChoosing(true);setError('')
    try{const result=await modelStorageRequest<{directory:string}>('choose',{},190000);if(result.directory){setDirectory(result.directory);setPlan(null)}}
    catch(failure){setError(failure instanceof Error?failure.message:'选择目录失败。')}
    finally{setChoosing(false)}
  }
  async function check(){
    setPending(true);setError('');setFinished(false)
    try{setPlan((await modelStorageRequest<{plan:ModelStoragePlan}>('plan',{directory},60000)).plan)}
    catch(failure){setPlan(null);setError(failure instanceof Error?failure.message:'检查目录失败。')}
    finally{setPending(false)}
  }
  async function switchDirectory(){
    if(!plan)return
    setPending(true);setError('');onChanging(true);applied.current=plan.id
    try{const result=await modelStorageRequest<{job:NonNullable<ModelStorageStatus['job']>}>('migrate',{planId:plan.id},60000);setState(current=>current?{...current,busy:true,job:result.job}:current);setPlan(null)}
    catch(failure){setError(failure instanceof Error?failure.message:'切换请求未确认，请查看下方状态。')}
    finally{setPending(false);await refreshRef.current()}
  }
  return <WorkspaceDialog open={open} title="模型存储位置" onClose={()=>{if(!migrating&&!pending&&!choosing)onClose()}}>
    <div className="model-storage-settings">
      <p className="storage-intro">通过 URL 或 ID 导入的模型，以及贴图、输入参考图，都会保存在这个文件夹。</p>
      <label>当前模型目录</label><code className="storage-path">{loading&&!state?'读取中…':state?.directory||'尚未连接本地组件'}</code>
      {state&&!state.available?<p className="storage-error" role="alert">当前目录不可用，请先连接对应磁盘或恢复文件夹。</p>:null}
      <label htmlFor="model-storage-directory">新存储目录</label>
      <div className="storage-path-input"><input id="model-storage-directory" value={directory} placeholder="选择空文件夹，或粘贴完整路径" disabled={disabled} onChange={event=>{setDirectory(event.target.value);setPlan(null);setFinished(false)}}/><button type="button" onClick={()=>void choose()} disabled={disabled}>{choosing?'等待选择…':'选择文件夹'}</button></div>
      <p className="storage-note">可选用其他磁盘。请选择空文件夹；已有文件不会被覆盖。</p>
      {taskBusy||(!migrating&&state?.busy)?<p className="storage-note">有模型正在导入或测评，任务结束后才能切换。</p>:null}
      {error?<p className="storage-error" role="alert">{error}</p>:null}
      {plan&&!migrating?<section className="storage-plan"><h3>确认复制范围</h3><p>{plan.models} 个模型 · 共 {plan.files} 个文件 · {storageBytes(plan.bytes)}</p><p>目标磁盘剩余 {storageBytes(plan.freeBytes)}</p><code className="storage-path">{plan.destination}</code><p>复制并校验后启用新目录，原文件保留。测评结果、人工记录及计时历史保持原位。</p></section>:null}
      {migrating&&job?<section className="storage-progress" aria-live="polite"><strong>{job.status==='verifying'?'核对文件中…':'正在复制模型…'}</strong><progress max={Math.max(job.bytes,1)} value={job.copiedBytes}/><span>{job.copied}/{job.files} 个文件 · {storageBytes(job.copiedBytes)} / {storageBytes(job.bytes)}</span><p>请保持本地组件运行。完成校验前不会切换目录。</p></section>:null}
      {finished?<p className="storage-success" role="status">已启用新目录，之后的导入会保存到这里。原目录仍保留，可在确认新目录正常后自行处理。</p>:null}
      <div className="dialog-actions"><button type="button" disabled={migrating||pending||choosing} onClick={onClose}>关闭</button>{!migrating?<button className="primary" type="button" disabled={disabled||!state?.available||!directory.trim()} onClick={()=>void(plan?switchDirectory():check())}>{pending?'处理中…':plan?'复制并切换':'检查新目录'}</button>:null}</div>
    </div>
  </WorkspaceDialog>
}
export function ModelStorageImportLocation({onOpen}:{onOpen:()=>void}){
  const [directory,setDirectory]=useState('')
  useEffect(()=>{let active=true;void modelStorageRequest<ModelStorageStatus>('status').then(data=>{if(active)setDirectory(data.directory)}).catch(()=>undefined);return()=>{active=false}},[])
  return <div className="import-storage-location"><span title={directory}>{directory?`模型保存到：${directory}`:'可在设置中查看或更改模型存储位置'}</span><button type="button" onClick={onOpen}>更改存储位置</button></div>
}
