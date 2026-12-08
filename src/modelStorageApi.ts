import { agentFetch } from './agentApi'
export type ModelStoragePlan = { id:string; source:string; destination:string; files:number; models:number; bytes:number; freeBytes:number; createdAt:string }
export type ModelStorageJob = { id:string; status:'copying'|'verifying'|'complete'|'error'; source:string; destination:string; files:number; copied:number; bytes:number; copiedBytes:number; message:string }
export type ModelStorageStatus = { ok:true; directory:string; defaultDirectory:string; available:boolean; busy:boolean; job:ModelStorageJob|null }
let session:Promise<string>|undefined
export class StorageUnavailableError extends Error {}
export async function modelStorageRequest<T>(endpoint:string,body?:unknown,timeout=15000,retried=false):Promise<T>{
  session ??= agentFetch('/api/model-storage/session',{headers:{'X-Model-Storage-Client':'browser'},signal:AbortSignal.timeout(5000),cache:'no-store'}).then(async response=>{
    if(response.status===404)throw new StorageUnavailableError('当前本地组件暂不支持修改模型目录，请使用更新后的本地组件。')
    if(!response.ok)throw Error('无法连接本地存储设置。')
    const data=await response.json();if(!data.ok||typeof data.token!=='string')throw new StorageUnavailableError('当前组件未提供存储设置。')
    return data.token as string
  }).catch(error=>{session=undefined;if(error?.name==='TimeoutError')throw Error('获取本地模型存储会话超时（5秒）；尚未启动拍照或 AI 审核。');throw error})
  const key=await session
  const response=await agentFetch('/api/model-storage/'+endpoint,{method:body===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(timeout),headers:{'X-Model-Storage-Client':'browser','X-Model-Storage-Token':key,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}).catch(error=>{if(error?.name==='TimeoutError')throw Error('本地模型存储请求超时（'+endpoint+'，'+timeout/1000+'秒）；不是 LLM 返回超时。');throw error})
  if(response.status===403){session=undefined;if(!retried&&(body===undefined||endpoint==='lease'))return modelStorageRequest<T>(endpoint,body,timeout,true)}
  const data=await response.json()
  if(!response.ok||!data.ok)throw Error(data.error||'模型目录操作失败，请重试。')
  return data as T
}
/** A live task lease spans local rendering, API calls and result persistence, even across tabs. */
export async function holdModelStorage(){
  let id:string
  try{id=(await modelStorageRequest<{id:string}>('lease',{})).id}
  catch(error){if(error instanceof StorageUnavailableError)return()=>{};throw error}
  let closed=false,renewing=false
  const heartbeat=setInterval(async()=>{
    if(closed||renewing)return
    renewing=true
    try{const next=await modelStorageRequest<{id:string}>('lease',{id});if(closed)void modelStorageRequest('lease',{id:next.id,release:true}).catch(()=>undefined);else id=next.id}
    catch{ /* The storage service independently locks an active import/AI handler. */ }
    finally{renewing=false}
  },30000)
  return()=>{if(closed)return;closed=true;clearInterval(heartbeat);void modelStorageRequest('lease',{id,release:true}).catch(()=>undefined)}
}
export function storageBytes(bytes:number){if(bytes<1024)return bytes+' B';const unit=bytes>=1024**3?'GB':'MB';return (bytes/(unit==='GB'?1024**3:1024**2)).toFixed(1)+' '+unit}
