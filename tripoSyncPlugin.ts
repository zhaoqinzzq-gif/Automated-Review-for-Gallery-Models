import { discoverAnimations, selectAnimations, downloadAnimation } from './tripoAnimations.ts'
import { combineAnimations } from './animationAssembly.ts'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { randomUUID, createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { downloadInputImages, selectPrimaryInputImage, type InputImagesResult } from './tripoInputImages.ts'
import { gen3dModelsDir } from './storagePaths.ts'

const execFileAsync = promisify(execFile)
const defaultCliPath = path.join(process.env.LOCALAPPDATA || process.env.USERPROFILE || '.', 'Gen3DEvalControl', 'app', 'runtime', 'win32-x64', 'tripo-account.exe')

type SyncRequest = {
  animationMode?: 'none' | 'all' | 'selected'
  animationIds?: string[]
  animationFingerprint?: string
  projectId?: string
  projectName?: string
  operatorId?: string
}

export type ImportRecord = Partial<InputImagesResult> & {
  projectId: string
  projectName: string
  operatorId?: string
  fileName: string
  animationSelectionKey?: string
  animationSources?: Array<{ id: string; name: string; clips: Array<{name:string;duration:number;tracks:number}> }>
  importedAt: string
}

type ProjectDetails = {
  project_id?: string
  project_name?: string
  operator?: {
    operator_id?: string
    status?: string
  }
}

function sendJson(response: ServerResponse, status: number, payload: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(payload))
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as SyncRequest
}

function safeName(value: string) {
  return value.replace(/[^a-zA-Z0-9 _+.-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'tripo-model'
}

export function readImportRecords(modelDir: string): ImportRecord[] {
  const metadataPath = path.join(modelDir, '.tripo-imports.json')
  if (!fs.existsSync(metadataPath)) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as unknown
    return Array.isArray(parsed) ? parsed as ImportRecord[] : []
  } catch {
    return []
  }
}

function writeImportRecords(modelDir: string, records: ImportRecord[]) {
  fs.writeFileSync(path.join(modelDir, '.tripo-imports.json'), `${JSON.stringify(records, null, 2)}\n`)
}

async function runCli(cliPath: string, args: string[]) {
  if (!fs.existsSync(cliPath)) throw new Error('Tripo CLI not found')
  const result = await execFileAsync(cliPath, [...args, '--output-format', 'json'], {
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 10 * 1024 * 1024,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !['TRIPO_API_KEY', 'TRIPO_BASE_URL'].includes(key))),
  })
  return JSON.parse(result.stdout.trim()) as Record<string, unknown>
}

function removeFailedOutput(outputPath: string) {
  if (fs.existsSync(outputPath)) fs.rmSync(outputPath, { force: true })
}

export function detectModelExtension(filePath: string) {
  const file = fs.openSync(filePath, 'r')
  const header = Buffer.alloc(512)
  const bytesRead = fs.readSync(file, header, 0, header.length, 0)
  fs.closeSync(file)
  const bytes = header.subarray(0, bytesRead)
  if (bytes.length >= 4 && bytes.toString('ascii', 0, 4) === 'glTF') return '.glb'
  const text = bytes.toString('utf8').trimStart()
  if (/^(?:; FBX|FBXHeaderExtension\s*:)/m.test(text)) return '.fbx'
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('该操作返回模型压缩包，不能把ZIP当作GLB读取。请导出含骨骼/动画且贴图内嵌的GLB或FBX后再导入。')
  if (text.startsWith('{') && /"asset"\s*:\s*\{/.test(text)) return '.gltf'
  if (bytes.length >= 18 && bytes.toString('ascii', 0, 18) === 'Kaydara FBX Binary') return '.fbx'
  if (/^(#|o\s|v\s|mtllib\s|usemtl\s)/m.test(text)) return '.obj'
  throw new Error('Downloaded operator result uses an unsupported or unrecognized model format')
}

export function tripoSyncPlugin(env: Record<string, string>): Plugin {
  const cliPath = process.env.TRIPO_ACCOUNT_CLI || env.TRIPO_ACCOUNT_CLI || defaultCliPath
  return {
    name: 'tripo-project-sync',
    configureServer(server) {
      server.middlewares.use('/api/tripo/animations', async (request, response) => {
        if(request.method!=='GET')return sendJson(response,405,{ok:false,error:'method not allowed'})
        try {const url=new URL(request.url??'/', 'http://localhost');const {catalog}=await discoverAnimations(url.searchParams.get('projectId')??'');sendJson(response,200,{ok:true,...catalog})}
        catch(error){sendJson(response,400,{ok:false,error:error instanceof Error?error.message:'动画查询失败，不能当作无动画。'})}
      })
      server.middlewares.use('/api/tripo/projects', async (request, response) => {
        if (request.method !== 'GET') return sendJson(response, 405, { ok: false, error: 'method not allowed' })
        try {
          const url = new URL(request.url ?? '/', 'http://localhost')
          const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0)
          const size = Math.min(100, Math.max(1, Number(url.searchParams.get('size') ?? 20) || 20))
          const type = url.searchParams.get('type') ?? 'all'
          const payload = await runCli(cliPath, ['project', 'list', '--offset', String(offset), '--size', String(size), '--type', type])
          sendJson(response, 200, { ok: true, ...payload })
        } catch (error) {
          sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : 'Tripo list failed' })
        }
      })

      server.middlewares.use('/api/tripo/import', async (request, response) => {
        if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: 'method not allowed' })
        try {
          const body = await readBody(request)
          const projectId = body.projectId?.trim()
          if (!projectId || !/^[a-zA-Z0-9_-]{1,200}$/.test(projectId)) return sendJson(response, 400, { ok: false, error: '请填写有效的 Project ID。' })
          const requestedOperatorId = body.operatorId?.trim()
          if (requestedOperatorId && !/^[a-zA-Z0-9_-]{1,200}$/.test(requestedOperatorId)) return sendJson(response, 400, { ok: false, error: '请填写有效的 Operator ID。' })
          const modelDir = gen3dModelsDir(process.cwd())
          fs.mkdirSync(modelDir, { recursive: true })
          const withInputImages = async (record: ImportRecord) => {
            const primary = selectPrimaryInputImage(record)
            const cached = record.inputImageStatus === 'ready' && primary.inputImageFiles.length === 1
              && primary.inputImageFiles.every((file) => /^input-images\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(file) && fs.existsSync(path.join(modelDir, file)))
            const result = cached ? { ...record, ...primary, inputImageSchemaVersion: 3 } : { ...record, ...await downloadInputImages(projectId, record.operatorId, modelDir) }
            writeImportRecords(modelDir, [result, ...readImportRecords(modelDir).filter((item) => item.fileName !== record.fileName)])
            return { inputImageStatus: result.inputImageStatus, inputImageCount: result.inputImageFiles?.length || 0, inputImageMessage: result.inputImageMessage }
          }
          // Resolve the selected/current operator before cache lookup: a project can acquire a rig or action later.
          const project = await runCli(cliPath, ['project', 'get', projectId]) as ProjectDetails
          const operatorId = requestedOperatorId || project.operator?.operator_id?.trim()
          const projectName = project.project_name?.trim() || body.projectName?.trim() || projectId
          if (!operatorId || !/^[a-zA-Z0-9_-]{1,200}$/.test(operatorId)) throw new Error('Project is visible, but no valid downloadable operator result was found')
          if (operatorId === project.operator?.operator_id && project.operator?.status && project.operator.status !== 'success') {
            throw new Error(`Project operator is not ready: ${project.operator.status}`)
          }
          const mode=body.animationMode??'all'
          if(!['none','all','selected'].includes(mode))throw Error('动画导入模式无效。')
          let discovery:Awaited<ReturnType<typeof discoverAnimations>>|undefined
          if(mode!=='none'){
            discovery=await discoverAnimations(projectId)
            if(discovery.catalog.operatorId!==operatorId||(body.animationFingerprint!==undefined&&body.animationFingerprint!==discovery.catalog.fingerprint))throw Error('动画列表或模型版本已变化，请重新查询动画后导入。')
          }
          const selected=discovery?selectAnimations(discovery.catalog,mode,body.animationIds):[]
          const selectionKey=selected.length?createHash('sha256').update(JSON.stringify({version:1,ids:selected.map(e=>e.id).sort(),operatorId})).digest('hex'):undefined
          const records = readImportRecords(modelDir)
          const existing = records.find(item => item.projectId === projectId && item.operatorId === operatorId && item.animationSelectionKey === selectionKey && fs.existsSync(path.join(modelDir,item.fileName)))
          if (existing) {
            const stat = fs.statSync(path.join(modelDir, existing.fileName))
            const imageResult = await withInputImages(existing)
            return sendJson(response, 200, { ok: true, alreadyImported: true, operatorId, fileName: existing.fileName, fileSize: stat.size, animationSources: existing.animationSources, ...imageResult })
          }

          const baseName = `z-tripo-${projectId.slice(0, 8)}-${safeName(projectName)}`
          const temporaryPath = path.join(modelDir, `.tripo-download-${projectId}-${randomUUID()}.tmp`)
          try {
            removeFailedOutput(temporaryPath)
            let animationSources:ImportRecord['animationSources']
            if(selected.length&&discovery){
              // CLI operator downloads can return only rig bytes. Export a base GLB, then attach selected existing assets.
              const downloaded=[]
              for(const entry of selected)downloaded.push({entry,bytes:await downloadAnimation(discovery.urls.get(entry.id)!)})
              await runCli(cliPath,['export',projectId,'--format','glb','--with-animation','--output',temporaryPath])
              const after=await discoverAnimations(projectId)
              if(after.catalog.fingerprint!==discovery.catalog.fingerprint)throw Error('导出期间项目版本已变化，已取消本次导入，请重新查询。')
              const combined=combineAnimations(fs.readFileSync(temporaryPath),downloaded)
              fs.writeFileSync(temporaryPath,combined.bytes)
              animationSources=combined.reports
            }else await runCli(cliPath, ['export', projectId, '--operator-id', operatorId, '--output', temporaryPath])
            if (!fs.existsSync(temporaryPath)) throw new Error('Tripo download completed without producing a model file')
            const extension = detectModelExtension(temporaryPath)
            let fileName = baseName + (selectionKey ? '-anim-'+selectionKey.slice(0,10) : '') + extension
            let outputPath = path.join(modelDir, fileName)
            if (fs.existsSync(outputPath)) {
              fileName = baseName + '-op-' + operatorId.slice(0,12) + extension
              outputPath = path.join(modelDir, fileName)
              if (fs.existsSync(outputPath)) {
                fileName = baseName + '-op-' + operatorId.slice(0,12) + '-' + randomUUID().slice(0,12) + extension
                outputPath = path.join(modelDir, fileName)
              }
            }
            // Exclusive copy prevents two simultaneous imports from replacing an existing variant.
            fs.copyFileSync(temporaryPath, outputPath, fs.constants.COPYFILE_EXCL)
            removeFailedOutput(temporaryPath)
            const stat = fs.statSync(outputPath)
            if (stat.size <= 0) {
              removeFailedOutput(outputPath)
              throw new Error('Tripo download produced an empty model file')
            }
            const nextRecord: ImportRecord = {
              projectId,
              projectName,
              operatorId,
              fileName,
              animationSelectionKey: selectionKey,
              animationSources,
              importedAt: new Date().toISOString(),
            }
            writeImportRecords(modelDir, [nextRecord, ...readImportRecords(modelDir).filter((item) => item.fileName !== nextRecord.fileName)])
            const imageResult = await withInputImages(nextRecord)
            sendJson(response, 200, { ok: true, alreadyImported: false, operatorId, fileName, fileSize: stat.size, animationSources, ...imageResult })
          } catch (downloadError) {
            removeFailedOutput(temporaryPath)
            throw downloadError
          }
        } catch (error) {
          sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : 'Tripo import failed' })
        }
      })
    },
  }
}
