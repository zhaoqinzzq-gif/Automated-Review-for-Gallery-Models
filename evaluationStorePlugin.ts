import { readV2Store, readV2Record, writeV2Record, readV2Index, v2IndexPath, clearV2Store, evidenceDirectory, readLegacyEvaluationStore, migrateLegacyStore } from './evaluationFiles.ts'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { gen3dDataDir, gen3dModelsDir, modelStorageSettingsPath } from './storagePaths.ts'

export type StoredEvaluation = {
  modelId: string
  prompt: string
  visual: string
  modelUrl: string
  fileName: string
  judgeModel: string
  evaluatedAt: string
  evaluation: unknown
}

type EvaluationStore = Record<string, StoredEvaluation>
let writeQueue = Promise.resolve()

function sendJson(response: ServerResponse, status: number, payload: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(payload))
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as StoredEvaluation
}

function storePath() {
  return path.join(gen3dDataDir(process.cwd()), 'ai-evaluations.json')
}

function storeRevision() {
  return [v2IndexPath(gen3dDataDir(process.cwd())), storePath(), modelStorageSettingsPath(process.cwd()), path.join(gen3dModelsDir(process.cwd()), 'manifest.json')].map(file => {
    try { const info = fs.statSync(file); return info.mtimeMs + ':' + info.size } catch { return 'missing' }
  }).join('|')
}

function readStore(): EvaluationStore {
 const dataDir=gen3dDataDir(process.cwd())
 return readV2Store(dataDir) ?? readLegacyEvaluationStore(dataDir)
}

function clearStore() {
 const dataDir=gen3dDataDir(process.cwd())
 if(!readV2Index(dataDir))migrateLegacyStore(dataDir)
 clearV2Store(dataDir)
}

export function getStoredEvaluation(fileName?: string) {
  if (!fileName) return undefined
  const dataDir=gen3dDataDir(process.cwd());if(readV2Index(dataDir))return readV2Record(dataDir,fileName)
  return readStore()[fileName]
}

export function saveStoredEvaluation(record: StoredEvaluation) {
 const operation=writeQueue.then(()=>{
  const dataDir=gen3dDataDir(process.cwd())
  if(!readV2Index(dataDir))migrateLegacyStore(dataDir)
  return writeV2Record(dataDir,record)
 })
 writeQueue=operation.then(()=>undefined,()=>undefined)
 return operation
}

export function evaluationStorePlugin(): Plugin {
  return {
    name: 'gallery-evaluation-store',
    configureServer(server) {
      server.middlewares.use('/api/evidence-images', (request,response)=>{
        if(!['GET','HEAD'].includes(request.method??'')){response.statusCode=405;response.end();return}
        const pathname=new URL(request.url??'/', 'http://localhost').pathname
        const match=pathname.match(/^\/([a-f0-9]{64})\.(jpg|png|webp)$/)
        if(!match){response.statusCode=404;response.end();return}
        const file=path.join(evidenceDirectory(gen3dDataDir(process.cwd())),match[1]+'.'+match[2]);let size:number
        try{size=fs.statSync(file).size}catch{response.statusCode=404;response.end();return}
        response.setHeader('Content-Type',match[2]==='jpg'?'image/jpeg':'image/'+match[2]);response.setHeader('Content-Length',size);response.setHeader('Cache-Control','private, max-age=3600');response.setHeader('X-Content-Type-Options','nosniff')
        if(request.method==='HEAD'){response.end();return}const stream=fs.createReadStream(file);stream.on('error',()=>response.destroy());response.on('close',()=>stream.destroy());stream.pipe(response)
      })
      server.middlewares.use('/api/evaluation-failures',async(request,response)=>{
        if(request.method!=='POST')return sendJson(response,405,{ok:false,error:'POST required'})
        try {
          const chunks:Buffer[]=[];let size=0
          for await(const chunk of request){const b=Buffer.from(chunk);size+=b.length;if(size>16384)return sendJson(response,413,{ok:false,error:'Too large'});chunks.push(b)}
          const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'))
          const clean=(v:unknown)=>typeof v==='string'?v.replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/https?:\/\/\S+/g,'[URL]').replace(/(?:sk-|gdn_)[A-Za-z0-9_-]+/g,'[redacted]').slice(0,1500):''
          const record={modelId:clean(raw.modelId),fileName:clean(raw.fileName),stage:clean(raw.stage),message:clean(raw.message),at:new Date().toISOString()}
          const dir=path.join(gen3dDataDir(process.cwd()),'evaluation-failures');fs.mkdirSync(dir,{recursive:true})
          fs.writeFileSync(path.join(dir,Date.now()+'-'+randomUUID()+'.json'),JSON.stringify(record),{flag:'wx'})
          return sendJson(response,200,{ok:true})
        } catch {return sendJson(response,500,{ok:false,error:'Unable to record failure'})}
      })
      server.middlewares.use('/api/evaluations', async (request, response) => {
        if (request.method === 'GET') {
          try {
            const revision = storeRevision()
            if (request.url?.includes('revision=1')) return sendJson(response, 200, { ok: true, revision })
            const evaluations = readStore()
            return sendJson(response, 200, { ok: true, revision, count: Object.keys(evaluations).length, evaluations })
          } catch (error) {
            return sendJson(response, 503, {ok:false,error:error instanceof Error ? error.message : '测评记录读取失败；不会按空库继续。'})
          }
        }
        if (request.method === 'DELETE') {
          try {
            await writeQueue
            clearStore()
            return sendJson(response, 200, { ok: true, count: 0 })
          } catch (error) {
            return sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : 'Unable to clear evaluations' })
          }
        }
        if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: 'method not allowed' })
        try {
          const record = await readBody(request)
          if (!record.fileName || !record.evaluation) return sendJson(response, 400, { ok: false, error: 'fileName and evaluation are required' })
          const count = await saveStoredEvaluation(record)
          sendJson(response, 200, { ok: true, count })
        } catch (error) {
          sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : 'Unable to persist evaluation' })
        }
      })
    },
  }
}
