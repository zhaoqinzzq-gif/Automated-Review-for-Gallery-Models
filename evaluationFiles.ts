import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import type {StoredEvaluation} from './evaluationStorePlugin.ts'
const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex')
const imagePattern=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/
const localPattern=/^\/api\/evidence-images\/([a-f0-9]{64})\.(jpg|png|webp)$/
const suffix={jpeg:'jpg',png:'png',webp:'webp'} as const
function atomic(file:string,value:unknown){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value));fs.renameSync(tmp,file)}
export function evidenceDirectory(dataDir:string){return path.join(dataDir,'evaluation-evidence')}
export function v2IndexPath(dataDir:string){return path.join(dataDir,'evaluation-store-v2','index.json')}
export function externalizeEvidence(value:unknown,dataDir:string):unknown{
 if(typeof value==='string'){
  const m=value.match(imagePattern);if(!m)return value
  const bytes=Buffer.from(m[2],'base64');if(!bytes.length||bytes.length>20*1024*1024||bytes.toString('base64')!==m[2])throw Error('Invalid embedded evidence image')
  const id=digest(bytes),ext=suffix[m[1] as keyof typeof suffix],directory=evidenceDirectory(dataDir),file=path.join(directory,id+'.'+ext);fs.mkdirSync(directory,{recursive:true})
  if(!fs.existsSync(file)){try{fs.writeFileSync(file,bytes,{flag:'wx'})}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error}}
  if(fs.statSync(file).size!==bytes.length||digest(fs.readFileSync(file))!==id)throw Error('Evidence content-addressed image mismatch')
  return '/api/evidence-images/'+id+'.'+ext
 }
 if(Array.isArray(value))return value.map(x=>externalizeEvidence(x,dataDir))
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,externalizeEvidence(v,dataDir)]))
 return value
}
export function hydrateEvidence(value:unknown,dataDir:string):unknown{
 if(typeof value==='string'){
  const m=value.match(localPattern);if(!m)return value
  const bytes=fs.readFileSync(path.join(evidenceDirectory(dataDir),m[1]+'.'+m[2]));if(digest(bytes)!==m[1])throw Error('Stored evidence image hash mismatch')
  return 'data:image/'+(m[2]==='jpg'?'jpeg':m[2])+';base64,'+bytes.toString('base64')
 }
 if(Array.isArray(value))return value.map(x=>hydrateEvidence(x,dataDir))
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hydrateEvidence(v,dataDir)]))
 return value
}
export function readLegacyEvaluationStore(dataDir: string): Record<string, StoredEvaluation> {
 const result: Record<string, StoredEvaluation> = {}
 for (const name of ['ai-evaluations.recovery.json', 'ai-evaluations.json']) {
  const file = path.join(dataDir, name)
  if (!fs.existsSync(file)) continue
  let parsed: unknown
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch { throw Error('测评结果文件无法读取：' + name + '；已停止写入，请先恢复备份，避免覆盖历史结果。') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('测评结果文件格式错误：' + name + '；已停止写入。')
  for (const [key, value] of Object.entries(parsed)) {
   const record = value as StoredEvaluation
   if (!record || record.fileName !== key || !record.evaluation) throw Error('测评记录无效：' + key + '；已停止写入。')
   const previous = result[key]
   if (!previous || !(Date.parse(previous.evaluatedAt) > Date.parse(record.evaluatedAt))) result[key] = record
  }
 }
 return result
}

type V2Index={version:2;entries:Record<string,string>;updatedAt:string;legacySha256?:string}
export function readV2Index(dataDir:string):V2Index|null{
 const file=v2IndexPath(dataDir)
 if(!fs.existsSync(file)){
  const records=path.join(dataDir,'evaluation-store-v2/records')
  if(fs.existsSync(records)&&fs.readdirSync(records).some(name=>name.endsWith('.json')))throw Error('测评索引缺失，但结果文件仍存在；已停止写入，请先恢复索引。')
  return null
 }
 const index=JSON.parse(fs.readFileSync(file,'utf8')) as V2Index
 if(!index||index.version!==2||!index.entries||typeof index.entries!=='object'||Array.isArray(index.entries))throw Error('Evaluation v2 index invalid')
 for(const [name,relative]of Object.entries(index.entries))if(relative!==digest(name)+'.json')throw Error('Evaluation v2 record path invalid')
 return index
}
export function readV2Store(dataDir:string):Record<string,StoredEvaluation>|null{
 const index=readV2Index(dataDir);if(!index)return null
 const result:Record<string,StoredEvaluation>={}
 for(const [name,file]of Object.entries(index.entries)){const record=JSON.parse(fs.readFileSync(path.join(dataDir,'evaluation-store-v2/records',file),'utf8'));if(record.fileName!==name||!record.evaluation)throw Error('Invalid stored evaluation '+name);result[name]=record}
 return result
}
export function readV2Record(dataDir:string,fileName:string){const index=readV2Index(dataDir),file=index?.entries[fileName];if(!file)return undefined;return hydrateEvidence(JSON.parse(fs.readFileSync(path.join(dataDir,'evaluation-store-v2/records',file),'utf8')),dataDir) as StoredEvaluation}
export function writeV2Record(dataDir:string,record:StoredEvaluation){
 if(!record?.fileName||!record.evaluation)throw Error('Invalid evaluation record')
 const index=readV2Index(dataDir);if(!index)throw Error('V2 store has not been migrated')
 const file=digest(record.fileName)+'.json',dest=path.join(dataDir,'evaluation-store-v2/records',file),compact=externalizeEvidence(record,dataDir)
 if(index.entries[record.fileName]&&fs.existsSync(dest)){
  const history=path.join(dataDir,'evaluation-history',digest(record.fileName));fs.mkdirSync(history,{recursive:true});fs.copyFileSync(dest,path.join(history,Date.now()+'-'+randomUUID()+'.json'),fs.constants.COPYFILE_EXCL)
 }
 atomic(dest,compact);index.entries[record.fileName]=file;index.updatedAt=new Date().toISOString();const prior=v2IndexPath(dataDir),history=path.join(dataDir,'evaluation-store-v2/index-history');fs.mkdirSync(history,{recursive:true});fs.copyFileSync(prior,path.join(history,Date.now()+'-'+randomUUID()+'.json'),fs.constants.COPYFILE_EXCL)
 atomic(prior,index);return Object.keys(index.entries).length
}
/** Run only after the active batch has saved and the server is idle. Legacy files are never deleted/rewritten. */
export function migrateLegacyStore(dataDir:string){
 if(readV2Index(dataDir))throw Error('Already migrated')
 const sources=['ai-evaluations.json','ai-evaluations.recovery.json'].map(n=>path.join(dataDir,n)).filter(f=>fs.existsSync(f))
 const before=new Map(sources.map(file=>[file,digest(fs.readFileSync(file))]))
 const records=readLegacyEvaluationStore(dataDir)
 const index:V2Index={version:2,entries:{},updatedAt:new Date().toISOString(),legacySha256:before.get(path.join(dataDir,'ai-evaluations.json'))};let imageReferences=0
 for(const [name,record]of Object.entries(records)){
  const compact=externalizeEvidence(record,dataDir) as StoredEvaluation
  if(JSON.stringify(hydrateEvidence(compact,dataDir))!==JSON.stringify(record))throw Error('Migration roundtrip differs: '+name)
  imageReferences+=(JSON.stringify(compact).match(/\/api\/evidence-images\//g)||[]).length
  const file=digest(name)+'.json';atomic(path.join(dataDir,'evaluation-store-v2/records',file),compact);index.entries[name]=file
 }
 for(const [file,sha] of before)if(digest(fs.readFileSync(file))!==sha)throw Error('Legacy store changed during migration; index not committed')
 atomic(v2IndexPath(dataDir),index)
 return {records:Object.keys(index.entries).length,imageReferences,legacySha256:index.legacySha256,legacyUnchanged:true}
}
export function clearV2Store(dataDir:string){const index=readV2Index(dataDir);if(!index)return false;const backup=path.join(dataDir,'evaluation-store-v2','index-before-clear-'+Date.now()+'.json');fs.copyFileSync(v2IndexPath(dataDir),backup);atomic(v2IndexPath(dataDir),{...index,entries:{},updatedAt:new Date().toISOString()});return true}
