import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { inputViewLabels, type ViewCalibration } from './src/viewCalibration.ts'
import { readImportRecords } from './tripoSyncPlugin.ts'
import { gen3dModelsDir } from './storagePaths.ts'

type SavedCalibration = ViewCalibration & { modelSize: number; modelMtime: number }

function settingsPath(root: string) {
  return path.join(gen3dModelsDir(root), '.view-calibration.json')
}

function readSettings(root: string): Record<string, SavedCalibration> {
  if (!fs.existsSync(settingsPath(root))) return {}
  return JSON.parse(fs.readFileSync(settingsPath(root), 'utf8'))
}

export function readViewCalibration(root: string, fileName: string, stat: fs.Stats): ViewCalibration | undefined {
  const record = readSettings(root)[fileName]
  if (record?.modelSize !== stat.size || record?.modelMtime !== stat.mtimeMs) return undefined
  return { frontYaw: record.frontYaw, imageViews: record.imageViews, updatedAt: record.updatedAt }
}

export function viewCalibrationPlugin(): Plugin {
  return {
    name: 'model-view-calibration',
    configureServer(server) {
      server.middlewares.use('/api/model-view-calibration', async (request, response) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        const reply = (status: number, payload: unknown) => { response.statusCode = status; response.end(JSON.stringify(payload)) }
        if (request.method !== 'POST') return reply(405, { ok: false, error: 'method not allowed' })
        try {
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of request) {
            size += chunk.length
            if (size > 65536) return reply(413, { ok: false, error: '校准数据过大。' })
            chunks.push(Buffer.from(chunk))
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          const { fileName, frontYaw, imageViews } = body
          const root = process.cwd()
          const dir = gen3dModelsDir(root)
          if (typeof fileName !== 'string' || /[\\/:]/.test(fileName) || !/\.(glb|gltf|fbx|obj)$/i.test(fileName)
            || !fs.existsSync(path.join(dir, fileName)) || typeof frontYaw !== 'number' || !Number.isFinite(frontYaw) || frontYaw < -180 || frontYaw > 180
            || (imageViews !== undefined && (!imageViews || typeof imageViews !== 'object' || Array.isArray(imageViews)))) return reply(400, { ok: false, error: '校准参数无效。' })
          const allowedImages = new Set(readImportRecords(dir).find((record) => record.fileName === fileName)?.inputImageFiles || [])
          if (imageViews !== undefined && Object.entries(imageViews).some(([file, view]) => !allowedImages.has(file) || typeof view !== 'string' || !Object.hasOwn(inputViewLabels, view))) {
            return reply(400, { ok: false, error: '输入图或视角标注无效。' })
          }
          const stat = fs.statSync(path.join(dir, fileName))
          const savedImageViews = imageViews ?? readViewCalibration(root, fileName, stat)?.imageViews ?? {}
          const calibration: SavedCalibration = { frontYaw, imageViews: savedImageViews, updatedAt: new Date().toISOString(), modelSize: stat.size, modelMtime: stat.mtimeMs }
          const settings = readSettings(root)
          const temporary = `${settingsPath(root)}.tmp`
          fs.writeFileSync(temporary, JSON.stringify({ ...settings, [fileName]: calibration }, null, 2))
          fs.renameSync(temporary, settingsPath(root))
          reply(200, { ok: true, calibration })
        } catch {
          reply(500, { ok: false, error: '保存视角校准失败，请重试。' })
        }
      })
    },
  }
}
