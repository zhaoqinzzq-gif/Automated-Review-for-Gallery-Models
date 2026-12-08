/** Frontend contract: never wait for a clip picker, never silently skip unavailable entries. */
export function automaticAnimationImport(payload: unknown) {
  const data=payload as {ok?:boolean;error?:string;operatorId?:string;fingerprint?:string;entries?:Array<{id:string;name:string;downloadable:boolean}>}|null
  if(!data?.ok||!Array.isArray(data.entries)||typeof data.operatorId!=='string'||!data.operatorId||typeof data.fingerprint!=='string'||!data.fingerprint)throw Error(data?.error||'动画查询失败，未将未知情况当作无动画。')
  const unavailable=data.entries.filter(entry=>!entry||entry.downloadable!==true)
  if(unavailable.length)throw Error(`有 ${unavailable.length} 条动画尚不可用，本次未导入，避免缺失片段。请待项目动画完成后重试。`)
  return {animationMode:'all' as const,animationFingerprint:data.fingerprint,operatorId:data.operatorId}
}
