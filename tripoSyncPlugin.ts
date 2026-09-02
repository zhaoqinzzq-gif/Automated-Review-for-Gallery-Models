import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

const execFileAsync = promisify(execFile)
const defaultCliPath = 'E:\\tripo-cli-win-v0.0.0-canary.364afc1\\tripo-cli-win-v0.0.0-canary.364afc1\\bin\\win32-x64\\tripo.exe'

type SyncRequest = {
  projectId?: string
  projectName?: string
  operatorId?: string
}

type ImportRecord = {
  projectId: string
  projectName: string
  operatorId?: string
  fileName: string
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

function readImportRecords(modelDir: string): ImportRecord[] {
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
  })
  return JSON.parse(result.stdout.trim()) as Record<string, unknown>
}

function removeFailedOutput(outputPath: string) {
  if (fs.existsSync(outputPath)) fs.rmSync(outputPath, { force: true })
}

function detectModelExtension(filePath: string) {
  const file = fs.openSync(filePath, 'r')
  const header = Buffer.alloc(512)
  const bytesRead = fs.readSync(file, header, 0, header.length, 0)
  fs.closeSync(file)
  const bytes = header.subarray(0, bytesRead)
  if (bytes.length >= 4 && bytes.toString('ascii', 0, 4) === 'glTF') return '.glb'
  const text = bytes.toString('utf8').trimStart()
  if (text.startsWith('{') && /asset\s*:\s*\{/.test(text)) return '.gltf'
  if (bytes.length >= 18 && bytes.toString('ascii', 0, 18) === 'Kaydara FBX Binary') return '.fbx'
  if (/^(#|o\s|v\s|mtllib\s|usemtl\s)/m.test(text)) return '.obj'
  throw new Error('Downloaded operator result uses an unsupported or unrecognized model format')
}

export function tripoSyncPlugin(env: Record<string, string>): Plugin {
  const cliPath = env.TRIPO_ACCOUNT_CLI || defaultCliPath
  return {
    name: 'tripo-project-sync',
    configureServer(server) {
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
          if (!projectId) return sendJson(response, 400, { ok: false, error: 'projectId is required' })
          const modelDir = path.join(process.cwd(), 'public', 'models')
          fs.mkdirSync(modelDir, { recursive: true })
          const records = readImportRecords(modelDir)
          const existing = records.find((item) => item.projectId === projectId)
          if (existing && fs.existsSync(path.join(modelDir, existing.fileName))) {
            const stat = fs.statSync(path.join(modelDir, existing.fileName))
            return sendJson(response, 200, { ok: true, alreadyImported: true, fileName: existing.fileName, fileSize: stat.size })
          }
          const project = await runCli(cliPath, ['project', 'get', projectId]) as ProjectDetails
          const operatorId = body.operatorId?.trim() || project.operator?.operator_id?.trim()
          const projectName = project.project_name?.trim() || body.projectName?.trim() || projectId
          if (!operatorId) throw new Error('Project is visible, but no downloadable operator result was found')
          if (project.operator?.status && project.operator.status !== 'success') {
            throw new Error(`Project operator is not ready: ${project.operator.status}`)
          }

          const baseName = `z-tripo-${projectId.slice(0, 8)}-${safeName(projectName)}`
          const temporaryPath = path.join(modelDir, `.tripo-download-${projectId}.tmp`)
          try {
            removeFailedOutput(temporaryPath)
            await runCli(cliPath, ['export', projectId, '--operator-id', operatorId, '--output', temporaryPath])
            if (!fs.existsSync(temporaryPath)) throw new Error('Tripo download completed without producing a model file')
            const extension = detectModelExtension(temporaryPath)
            let fileName = baseName + extension
            let outputPath = path.join(modelDir, fileName)
            if (fs.existsSync(outputPath)) {
              fileName = baseName + '-' + projectId.slice(0, 8) + extension
              outputPath = path.join(modelDir, fileName)
            }
            fs.renameSync(temporaryPath, outputPath)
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
              importedAt: new Date().toISOString(),
            }
            writeImportRecords(modelDir, [nextRecord, ...records.filter((item) => item.projectId !== projectId)])
            sendJson(response, 200, { ok: true, alreadyImported: false, fileName, fileSize: stat.size })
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
