import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
export type AnimationEntry = { id: string; name: string; status: string; downloadable: boolean }
export type AnimationCatalog = { projectId: string; operatorId: string; entries: AnimationEntry[]; fingerprint: string }
const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value)
const hosts = new Set(['tripo-data.rg1.data.tripo3d.com','tripo-data-public.rg1.data.tripo3d.com','tripo-public.tripo3d.ai'])
export function assetUrl(value: string) {
  const url = new URL(value)
  if(url.protocol !== 'https:' || url.port || url.username || url.password || !hosts.has(url.hostname)) throw Error('动画资源域名不支持，未下载。')
  return url
}
export function catalogFromDetail(projectId: string, detail: any) {
  if (!validId(projectId) || (detail.id ?? detail.project_id) !== projectId || !validId(detail.operator?.operator_id)) throw Error('动画查询项目或版本不匹配。')
  const op=detail.operator
  if (!Array.isArray(op.retarget)) {
    // This API omits retarget for non-rigged assets; don't treat unknown rigged responses as empty.
    if(op.is_rigged !== false) throw Error('项目详情缺少动画列表，不能判定为0段。')
  }
  const raw=op.retarget ?? []
  if(raw.length>64) throw Error('动画记录超过64段检查预算。')
  const urls=new Map<string,string>(), seen=new Set<string>()
  const entries: AnimationEntry[]=raw.map((a:any,index:number)=>{
    const id=a.operator_id ?? a.id
    if(!validId(id)||seen.has(id))throw Error('动画标识缺失或重复，无法安全选择。')
    seen.add(id)
    const status=typeof a.status==='string'?a.status:'unknown'
    let downloadable=false
    if(status==='success'&&typeof a.model_url==='string') {assetUrl(a.model_url);urls.set(id,a.model_url);downloadable=true}
    return {id,name:typeof a.name==='string'&&a.name.trim()?a.name:`未命名动画 ${index+1}`,status,downloadable}
  })
  const fingerprint=createHash('sha256').update(JSON.stringify({operatorId:op.operator_id,entries})).digest('hex')
  return {catalog:{projectId,operatorId:op.operator_id,entries,fingerprint} as AnimationCatalog,urls}
}
export async function discoverAnimations(projectId: string) {
  if(!validId(projectId))throw Error('无效项目ID。')
  let yaml='';try{yaml=await fs.readFile(path.join(os.homedir(),'.tripo','credentials.yaml'),'utf8')}catch{throw Error('请先登录默认Tripo账号。')}
  const p=yaml.match(/^( +)default:[ \t]*\r?$/m);const lines:string[]=[]
  if(p)for(const line of yaml.slice(p.index!+p[0].length).split(/\r?\n/)){if(!line.trim())continue;if(line.length-line.trimStart().length<=p[1].length)break;lines.push(line)}
  const jwt=lines.join('\n').match(/^\s*jwt:[ \t]*["']?([^\s"']+)["']?[ \t]*$/m)?.[1]
  if(!jwt)throw Error('请先登录默认Tripo账号。')
  let response:Response
  try {response=await fetch(`https://api.tripo3d.ai/v2/studio/project/detail/v3/${encodeURIComponent(projectId)}`,{headers:{Authorization:`Bearer ${jwt}`,Origin:'https://studio.tripo3d.ai'},redirect:'error',signal:AbortSignal.timeout(30000)})}catch{throw Error('动画查询网络错误，请重试；未当作无动画。')}
  if(!response.ok)throw Error(`动画查询失败（HTTP ${response.status}），请确认账号权限。`)
  const body=await response.json() as {code?:number;data?:any}
  if(body.code!==0||!body.data)throw Error('动画详情查询失败。')
  return catalogFromDetail(projectId,body.data)
}
export function selectAnimations(catalog:AnimationCatalog,mode:unknown,ids:unknown) {
  if(mode==='none')return []
  if(mode!=='all'&&mode!=='selected')throw Error('请选择仅模型、全部动画或指定动画。')
  if(mode==='selected'&&(!Array.isArray(ids)||!ids.length||ids.length>64||ids.some(id=>!validId(id))||new Set(ids).size!==ids.length))throw Error('请选择至少一个有效且不重复的动画ID。')
  const selected=mode==='all'?catalog.entries:catalog.entries.filter(e=>(ids as string[]).includes(e.id))
  if(mode==='selected'&&selected.length!==(ids as string[]).length)throw Error('所选动画已变化，请重新查询。')
  if(selected.some(e=>!e.downloadable))throw Error('所选动画尚未成功或资源缺失；请仅选择可用片段，不会静默漏导。')
  return selected
}
export async function downloadAnimation(url:string) {
  let response:Response
  try{response=await fetch(assetUrl(url),{redirect:'error',signal:AbortSignal.timeout(90000)})}catch{throw Error('动画下载网络错误。')}
  if(!response.ok||!response.body)throw Error(`动画下载失败（HTTP ${response.status}）。`)
  const limit=64*1024*1024
  if(Number(response.headers.get('content-length'))>limit){await response.body.cancel();throw Error('动画文件超过64MB限制。')}
  let size=0;const chunks:Uint8Array[]=[]
  for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw Error('动画文件超过64MB限制。');chunks.push(chunk)}
  return Buffer.concat(chunks)
}
