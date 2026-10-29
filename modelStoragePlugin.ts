import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import { modelStorage, StorageBusyError } from './modelStorage.ts'
import { gen3dModelsDir } from './storagePaths.ts'
import { serveFile } from './local-agent/http.mjs'

const execute=promisify(execFile)
const localAddress=(value='')=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(value)
function allowed(request:IncomingMessage){
  if(!localAddress(request.socket.remoteAddress))return false
  let self:string
  try{const url=new URL('http://'+request.headers.host);if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))return false;self=url.origin}catch{return false}
  const origin=request.headers.origin
  if(origin&&origin!==self&&!(process.env.GEN3D_AGENT_MODE==='1'&&origin==='https://garden.tripolabs.com'))return false
  return request.headers['x-model-storage-client']==='browser'
}
function send(response:ServerResponse,status:number,body:unknown){response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(body))}
async function body(request:IncomingMessage){
  if(!String(request.headers['content-type']).startsWith('application/json'))throw Error('需要 JSON 请求')
  const chunks:Buffer[]=[];let size=0
  for await(const part of request){size+=part.length;if(size>8192)throw Error('请求内容过大');chunks.push(Buffer.from(part))}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
async function chooseFolder(){
  try{
    if(process.platform==='win32'){
      const script=`Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '选择用于存放模型的空文件夹'
$dialog.ShowNewFolderButton = $true
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) } } finally { $dialog.Dispose(); $owner.Dispose() }`
      return (await execute('powershell.exe',['-NoProfile','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:180000,maxBuffer:32768})).stdout.trim()
    }
    if(process.platform==='darwin')return (await execute('/usr/bin/osascript',['-e','POSIX path of (choose folder with prompt "选择用于存放模型的空文件夹")'],{timeout:180000,maxBuffer:32768})).stdout.trim()
    throw Error('当前系统请直接填写文件夹的完整路径。')
  }catch(error){if(String((error as {stderr?:string}).stderr).includes('(-128)'))return '';throw Error('未能选择文件夹，可直接粘贴完整路径。')}
}
export function modelStorageSettingsPlugin():Plugin{
  return {name:'model-storage-settings',configResolved(config){config.server.fs.deny.push('**/data/model-storage.json*')},configureServer(server){
    const token=randomBytes(32).toString('hex'),storage=modelStorage()
    let choosing=false
    const route=(endpoint:string,method:string,handler:(data:any)=>unknown|Promise<unknown>)=>{
      server.middlewares.use('/api/model-storage'+endpoint,async(request,response)=>{
        if(request.method!==method){send(response,405,{ok:false,error:method+' required'});return}
        if(!allowed(request)){send(response,403,{ok:false,error:'请通过本机 Demo 修改模型目录。'});return}
        if(endpoint!=='/session'){
          const supplied=String(request.headers['x-model-storage-token']||'')
          if(!/^[a-f0-9]{64}$/.test(supplied)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(token))){send(response,403,{ok:false,error:'目录设置会话已过期，请重新打开设置。'});return}
        }
        try{send(response,200,await handler(method==='POST'?await body(request):undefined))}
        catch(error){send(response,error instanceof StorageBusyError?409:400,{ok:false,error:error instanceof Error?error.message:'目录设置失败'})}
      })
    }
    route('/session','GET',()=>({ok:true,token}))
    route('/status','GET',()=>storage.status())
    route('/choose','POST',async()=>{if(choosing)throw Error('文件夹选择窗口已打开。');choosing=true;try{return{ok:true,directory:await chooseFolder()}}finally{choosing=false}})
    route('/plan','POST',async data=>({ok:true,plan:await storage.prepare(data.directory)}))
    route('/migrate','POST',async data=>({ok:true,job:await storage.start(data.planId)}))
    route('/lease','POST',data=>({ok:true,...storage.lease(typeof data.id==='string'?data.id:undefined,data.release===true)}))
  }}
}
/** Protect the actual asynchronous writer/AI handler, including work after client disconnect. */
export function guardModelStorage(plugin:Plugin):Plugin{
  const configure=plugin.configureServer
  if(typeof configure!=='function')return plugin
  return {...plugin,configureServer(server){
    const middleware=server.middlewares
    const install=middleware.use.bind(middleware)
    const guardedUse=(route:string,handler:(req:IncomingMessage,res:ServerResponse,next:()=>void)=>unknown)=>{
      if(!['/api/tripo/import','/api/model-view-calibration','/api/inspect-asset','/api/evaluate-gallery'].includes(route)){install(route,handler as never);return}
      install(route,async(req,res,next)=>{
        let release:(()=>void)|undefined
        try{release=modelStorage().use();await handler(req,res,next)}
        catch(error){if(!res.headersSent)send(res,error instanceof StorageBusyError?409:500,{ok:false,error:error instanceof Error?error.message:'本地模型任务失败'})}
        finally{release?.()}
      })
    }
    // Vite's server is itself proxied: do not assign through an inherited server property.
    const guardedMiddleware=new Proxy(middleware,{get(target,key,receiver){return key==='use'?guardedUse:Reflect.get(target,key,receiver)}})
    const proxy=new Proxy(server,{get(target,key,receiver){return key==='middlewares'?guardedMiddleware:Reflect.get(target,key,receiver)}})
    return configure.call(this,proxy)
  }}
}
/** Vite does not use public/models when a custom directory is active. */
export function modelStorageFilesPlugin():Plugin{
  return {name:'model-storage-files',configureServer(server){
    if(process.env.GEN3D_AGENT_MODE==='1')return
    server.middlewares.use('/models',(req,res)=>{
      let relative:string
      try{relative=decodeURIComponent(new URL(req.url||'/','http://localhost').pathname).replace(/^\//,'')}catch{send(res,400,{error:'Invalid model path'});return}
      try{const directory=gen3dModelsDir();if(!fs.existsSync(directory)){send(res,503,{error:'模型存储目录不可用，请连接磁盘后重试。'});return};serveFile(req,res,directory,relative,true)}catch{send(res,503,{error:'模型目录无法读取。'})}
    })
  }}
}
