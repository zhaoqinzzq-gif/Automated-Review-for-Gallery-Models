export const maximumRoundSize=8
export type ScopedModel={fileName?:string;modelUrl:string}
export function parseEvaluationScope(input:string){
  const ids=input.trim()?input.trim().split(/[\s,;，；]+/).filter(Boolean).map(s=>s.toLowerCase()):[]
  if(ids.some(id=>!/^\b[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b$/.test(id)))throw Error('测评范围只接受完整Project ID，每行一个。')
  const unique=[...new Set(ids)],prefixes=new Map<string,string>();for(const id of unique){const prefix=id.slice(0,8);if(prefixes.has(prefix)&&prefixes.get(prefix)!==id)throw Error('Project ID前缀冲突，需要按文件名进一步确认。');prefixes.set(prefix,id)}
  return unique
}
export function inEvaluationScope(row:ScopedModel,ids:readonly string[]){return !ids.length||ids.some(id=>row.fileName?.toLowerCase().startsWith('z-tripo-'+id.slice(0,8)+'-'))}
export function roundKey(scope:readonly string[]){return 'gen3d-evaluation-round-v1:'+([...scope].sort().join(',')||'all')}
export type Attempt={count:number;status:'running'|'success'|'failed';at:string}
export function attemptsFor(key:string,storage:Pick<Storage,'getItem'>):Record<string,Attempt>{
  const raw=storage.getItem(key)
  if(raw===null)return {}
  let parsed:unknown
  try{parsed=JSON.parse(raw)}catch{throw Error('测评尝试记录无法读取，暂不继续，避免重复计费。')}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('测评尝试记录格式无效，暂不继续。')
  for(const value of Object.values(parsed)){const v=value as Attempt;if(!v||!Number.isSafeInteger(v.count)||v.count<1||!['running','success','failed'].includes(v.status)||typeof v.at!=='string')throw Error('测评尝试记录损坏，暂不继续。')}
  return parsed as Record<string,Attempt>
}
export function markRoundAttempt(key:string,file:string,status:Attempt['status'],storage:Pick<Storage,'getItem'|'setItem'>){const map=attemptsFor(key,storage);map[file]={count:status==='running'?(map[file]?.count??0)+1:map[file]?.count??1,status,at:new Date().toISOString()};storage.setItem(key,JSON.stringify(map))}
