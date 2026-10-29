import fs from 'node:fs/promises'
import { createReadStream, constants, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { defaultModelsDir, gen3dModelsDir, modelStorageSettingsPath } from './storagePaths.ts'

type FileEntry = { name: string; size: number; mtimeMs: number; mode: number }
export type StoragePlan = { id:string; source:string; destination:string; files:number; models:number; bytes:number; freeBytes:number; createdAt:string }
export type StorageJob = { id:string; status:'copying'|'verifying'|'complete'|'error'; source:string; destination:string; files:number; copied:number; bytes:number; copiedBytes:number; message:string }
type InternalPlan = StoragePlan & { entries:FileEntry[]; directories:string[]; fingerprint:string }
const within = (base:string, candidate:string) => { const relative=path.relative(base,candidate); return !relative || (!relative.startsWith('..'+path.sep) && relative!=='..' && !path.isAbsolute(relative)) }
const fingerprint = (entries:FileEntry[], directories:string[]) => createHash('sha256').update(JSON.stringify({entries,directories})).digest('hex')
const modelExtension = /\.(glb|gltf|fbx|obj)$/i
export class StorageBusyError extends Error {}
async function fileHash(file:string) { const hash=createHash('sha256');for await(const part of createReadStream(file))hash.update(part);return hash.digest('hex') }
async function inventory(root:string, ignoredMarker?:string) {
  const entries:FileEntry[]=[],directories:string[]=[]
  async function walk(relative:string) {
    const dir=path.join(root,relative)
    const info=await fs.lstat(dir)
    if(info.isSymbolicLink()||!info.isDirectory())throw Error('模型库包含链接目录或特殊文件，请先处理后再切换。')
    for(const item of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
      if(!relative && item.name === ignoredMarker)continue
      if(item.name.startsWith('.model-storage-copy-'))throw Error('模型库中有未完成的目录切换记录。')
      const name=path.join(relative,item.name),stat=await fs.lstat(path.join(root,name))
      if(stat.isSymbolicLink())throw Error('模型库中存在符号链接，不能自动复制到其他目录。')
      if(stat.isDirectory()){directories.push(name);await walk(name)}
      else if(stat.isFile()){entries.push({name,size:stat.size,mtimeMs:stat.mtimeMs,mode:stat.mode});if(entries.length>100000)throw Error('目录文件过多，请检查是否选中了整个磁盘或无关目录。')}
      else throw Error('模型库包含特殊文件，无法安全复制。')
    }
  }
  try { await walk('') } catch(error) { if((error as NodeJS.ErrnoException).code==='ENOENT')throw Error('当前模型目录不可用，请先连接磁盘或恢复目录。');throw error }
  return {entries,directories, fingerprint:fingerprint(entries,directories)}
}
async function emptyDestination(input:string,source:string) {
  if(typeof input!=='string'||!input.trim()||!path.isAbsolute(input.trim())||input.split('').some(char=>char.charCodeAt(0)<32))throw Error('请输入完整的本地文件夹路径。')
  const proposed=path.resolve(input.trim())
  if(proposed===path.parse(proposed).root)throw Error('请选择专门存放模型的空文件夹，不要选择磁盘根目录。')
  let destination:string,exists=false
  try {
    const stat=await fs.lstat(proposed)
    if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('目标必须是普通文件夹，不能是文件或链接。')
    destination=await fs.realpath(proposed);exists=true
  } catch(error) {
    if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error
    destination=path.join(await fs.realpath(path.dirname(proposed)),path.basename(proposed))
  }
  if(within(source,destination)||within(destination,source))throw Error('新目录不能是当前目录，也不能与当前模型目录相互嵌套。')
  if(exists&&(await fs.readdir(destination)).length)throw Error('目标文件夹不是空的。请选择空文件夹，现有文件不会被覆盖。')
  await fs.access(exists?destination:path.dirname(destination),constants.W_OK)
  const disk=await fs.statfs(exists?destination:path.dirname(destination))
  return {destination,exists,freeBytes:disk.bavail*disk.bsize}
}
export class ModelStorage {
  private operations=0
  private leases=new Map<string,number>()
  private plan?:InternalPlan
  private pending=false
  private job?:StorageJob
  private jobPromise:Promise<void>=Promise.resolve()
  private root:string
  constructor(root:string){this.root=path.resolve(root)}
  private activeLeases(){const now=Date.now();for(const[id,expires]of this.leases)if(expires<=now)this.leases.delete(id);return this.leases.size}
  get migrating(){return this.pending||this.job?.status==='copying'||this.job?.status==='verifying'}
  private checkAvailable(){
    const directory=gen3dModelsDir(this.root)
    if(existsSync(modelStorageSettingsPath(this.root))){
      try{if(!statSync(directory).isDirectory())throw Error('missing')}catch{throw Error('当前模型存储目录不可用，请先连接磁盘或恢复文件夹；不会重新创建空模型库。')}
    }
  }
  use(){if(this.migrating)throw new StorageBusyError('模型目录正在切换，请完成后再导入或测评。');this.checkAvailable();this.operations++;let closed=false;return()=>{if(!closed){closed=true;this.operations--}}}

  lease(id?:string,release=false){
    if(release){if(id)this.leases.delete(id);return{id:id??'',expiresAt:0}}
    if(this.migrating)throw new StorageBusyError('模型目录正在切换，请稍后再开始任务。')
    this.checkAvailable()
    const key=id&&this.leases.has(id)?id:randomUUID(),expiresAt=Date.now()+180000
    this.leases.set(key,expiresAt);return{id:key,expiresAt}
  }
  async status(){
    const directory=gen3dModelsDir(this.root)
    let available=true
    try{available=(await fs.stat(directory)).isDirectory()}catch{available=false}
    return {ok:true,directory,defaultDirectory:defaultModelsDir(this.root),available,busy:this.migrating||this.operations>0||this.activeLeases()>0,job:this.job?{...this.job}:null}
  }
  async prepare(destination:string):Promise<StoragePlan>{
    if(this.migrating||this.operations||this.activeLeases())throw new StorageBusyError('有模型正在导入或测评，请任务结束后再修改存储位置。')
    const source=await fs.realpath(gen3dModelsDir(this.root))
    const target=await emptyDestination(destination,source)
    const contents=await inventory(source),bytes=contents.entries.reduce((sum,item)=>sum+item.size,0)
    if(target.freeBytes<bytes)throw Error('目标磁盘可用空间不足。')
    const plan:InternalPlan={id:randomUUID(),source,destination:target.destination,files:contents.entries.length,models:contents.entries.filter(e=>modelExtension.test(e.name)).length,bytes,freeBytes:target.freeBytes,createdAt:new Date().toISOString(),...contents}
    this.plan=plan
    const {entries:_,directories:__,fingerprint:___,...publicPlan}=plan
    return publicPlan
  }
  async start(planId:string){
    if(this.migrating||this.operations||this.activeLeases())throw new StorageBusyError('有模型正在导入或测评，请任务结束后再切换目录。')
    const plan=this.plan
    if(!plan||plan.id!==planId||Date.now()-Date.parse(plan.createdAt)>600000)throw Error('目录检查已过期，请重新检查。')
    this.pending=true
    try{
      if(await fs.realpath(gen3dModelsDir(this.root))!==plan.source)throw Error('当前目录已改变，请重新检查。')
      const target=await emptyDestination(plan.destination,plan.source)
      if(target.destination!==plan.destination||target.freeBytes<plan.bytes)throw Error('目标目录或可用空间发生变化，请重新检查。')
      if((await inventory(plan.source)).fingerprint!==plan.fingerprint)throw Error('模型库内容已改变，请重新检查。')
      this.job={id:plan.id,status:'copying',source:plan.source,destination:plan.destination,files:plan.files,copied:0,bytes:plan.bytes,copiedBytes:0,message:'正在复制模型和关联资源'}
      this.plan=undefined
      this.jobPromise=this.copy(plan,target.exists).catch(error=>{this.job={...this.job!,status:'error',message:(error instanceof Error?error.message:'复制失败')+' 当前模型目录未切换；原文件保留，目标中的未完成副本也保留。'}})
      return {...this.job}
    }finally{this.pending=false}
  }
  async settled(){await this.jobPromise;return this.status()}
  private async copy(plan:InternalPlan,exists:boolean){
    const job=this.job!,target=plan.destination
    if(!exists)await fs.mkdir(target)
    if((await fs.readdir(target)).length)throw Error('目标目录已被其他程序写入，停止切换。')
    const marker=path.join(target,'.model-storage-copy-'+plan.id)
    await fs.writeFile(marker,JSON.stringify({source:plan.source,files:plan.files,createdAt:plan.createdAt}),{flag:'wx'})
    for(const directory of plan.directories)await fs.mkdir(path.join(target,directory))
    const hashes=new Map<string,string>()
    for(const file of plan.entries){
      if(!within(target,path.resolve(target,file.name)))throw Error('无效的文件路径。')
      const from=path.join(plan.source,file.name),to=path.join(target,file.name)
      const realParent=await fs.realpath(path.dirname(to))
      if(!within(target,realParent)||(await fs.lstat(from)).isSymbolicLink())throw Error('复制过程中目录路径发生变化。')
      const hash=await fileHash(from)
      await fs.copyFile(from,to,constants.COPYFILE_EXCL)
      if(await fileHash(to)!==hash)throw Error('文件校验失败：'+file.name)
      const sourceStat=await fs.stat(from)
      if(sourceStat.size!==file.size||sourceStat.mtimeMs!==file.mtimeMs)throw Error('源文件在复制时发生改变：'+file.name)
      await fs.utimes(to,sourceStat.atime,sourceStat.mtime)
      hashes.set(file.name,hash);job.copied++;job.copiedBytes+=file.size
    }
    job.status='verifying';job.message='正在核对文件与关联记录'
    if((await inventory(plan.source)).fingerprint!==plan.fingerprint)throw Error('复制过程中源模型库发生改变。')
    // The hash check also detects source content changes with an unchanged timestamp.
    for(const file of plan.entries){if(await fileHash(path.join(plan.source,file.name))!==hashes.get(file.name))throw Error('源模型内容发生改变。')}
    // Timestamp precision may differ between filesystems. Rebind only verified calibration records.
    if(hashes.has('.view-calibration.json')){
      const file=path.join(target,'.view-calibration.json'),settings=JSON.parse(await fs.readFile(file,'utf8'))
      for(const[name,value]of Object.entries(settings)){
        const record=value as {modelSize?:number;modelMtime?:number},source=plan.entries.find(e=>e.name===name)
        if(source&&record.modelSize===source.size&&record.modelMtime===source.mtimeMs)record.modelMtime=(await fs.stat(path.join(target,name))).mtimeMs
      }
      await fs.writeFile(file,JSON.stringify(settings,null,2))
    }
    const targetInventory=await inventory(target,path.basename(marker))
    if(targetInventory.entries.length!==plan.entries.length||JSON.stringify(targetInventory.directories)!==JSON.stringify(plan.directories))throw Error('目标目录在复制过程中发生改变，请重新检查。')
    for(const file of targetInventory.entries){
      if(!hashes.has(file.name))throw Error('目标目录出现非本次复制的文件。')
      if(file.name!=='.view-calibration.json'&&await fileHash(path.join(target,file.name))!==hashes.get(file.name))throw Error('目标文件在校验期间改变：'+file.name)
    }
    const config=modelStorageSettingsPath(this.root),temp=config+'.'+randomUUID()+'.tmp'
    await fs.mkdir(path.dirname(config),{recursive:true})
    const handle=await fs.open(temp,'wx',0o600)
    try{await handle.writeFile(JSON.stringify({version:1,modelsDirectory:target,previousDirectory:plan.source,updatedAt:new Date().toISOString()},null,2)+'\n');await handle.sync()}finally{await handle.close()}
    // Remove only this job's own marker. The source directory and its files are never removed.
    await fs.unlink(marker)
    await fs.rename(temp,config)
    job.status='complete';job.message='已切换到新目录；原目录仍保留，后续导入将写入新目录。'
  }
}
const controllers=new Map<string,ModelStorage>()
export function modelStorage(root=process.cwd()) {const key=path.resolve(root);let controller=controllers.get(key);if(!controller){controller=new ModelStorage(key);controllers.set(key,controller)}return controller}
