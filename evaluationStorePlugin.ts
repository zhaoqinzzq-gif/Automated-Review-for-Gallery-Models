import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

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
  return path.join(process.cwd(), 'data', 'ai-evaluations.json')
}

function readStore(): EvaluationStore {
  const filePath = storePath()
  const recoveryPath = path.join(process.cwd(), 'data', 'ai-evaluations.recovery.json')
  for (const candidate of [filePath, recoveryPath]) {
    if (!fs.existsSync(candidate)) continue
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as EvaluationStore
    } catch {
      // Try the recovery snapshot when the active file was observed mid-write.
    }
  }
  return {}
}

function writeStore(store: EvaluationStore) {
  const filePath = storePath()
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temporaryPath = `${filePath}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  fs.writeFileSync(temporaryPath, `${JSON.stringify(store, null, 2)}\n`)
  fs.renameSync(temporaryPath, filePath)
}

function clearStore() {
  writeStore({})
  const recoveryPath = path.join(process.cwd(), 'data', 'ai-evaluations.recovery.json')
  fs.writeFileSync(recoveryPath, '{}\n', 'utf8')
}

export function getStoredEvaluation(fileName?: string) {
  if (!fileName) return undefined
  return readStore()[fileName]
}

export function saveStoredEvaluation(record: StoredEvaluation) {
  const operation = writeQueue.then(() => {
    const evaluations = readStore()
    evaluations[record.fileName] = record
    writeStore(evaluations)
    const recoveryPath = path.join(process.cwd(), 'data', 'ai-evaluations.recovery.json')
    fs.copyFileSync(storePath(), recoveryPath)
    return Object.keys(evaluations).length
  })
  writeQueue = operation.then(() => undefined, () => undefined)
  return operation
}

export function evaluationStorePlugin(): Plugin {
  return {
    name: 'gallery-evaluation-store',
    configureServer(server) {
      server.middlewares.use('/api/evaluations', async (request, response) => {
        if (request.method === 'GET') {
          const evaluations = readStore()
          return sendJson(response, 200, { ok: true, count: Object.keys(evaluations).length, evaluations })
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
