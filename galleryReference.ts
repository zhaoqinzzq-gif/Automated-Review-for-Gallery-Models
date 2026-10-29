import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { readImportRecords } from './tripoSyncPlugin.ts'
import { selectPrimaryInputImage } from './tripoInputImages.ts'
import { galleryRulesVersion } from './src/referencePolicy.ts'
import { gen3dModelsDir } from './storagePaths.ts'

export interface PrimaryReference {
  status: 'available' | 'unavailable' | 'error'
  reason: string
  file?: string
  digest?: string
  imageDataUrl?: string
}

export async function loadPrimaryReference(root: string, fileName?: string): Promise<PrimaryReference> {
  if (!fileName || path.basename(fileName) !== fileName || /[\\/]/.test(fileName)) {
    return { status: 'unavailable', reason: '没有可关联的本地模型文件。' }
  }
  const modelDir = gen3dModelsDir(root)
  const record = readImportRecords(modelDir).find((item) => item.fileName === fileName)
  const file = selectPrimaryInputImage(record).inputImageFiles[0]
  if (!file) return { status: 'unavailable', reason: '该模型没有已关联的主输入图。' }
  if (!/^input-images\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(file)) {
    return { status: 'error', reason: '主输入图路径不符合本地安全规则。' }
  }
  try {
    const realModelDir = await fs.realpath(modelDir)
    const realImage = await fs.realpath(path.join(modelDir, file))
    const relative = path.relative(realModelDir, realImage)
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('outside model directory')
    const stat = await fs.stat(realImage)
    if (!stat.isFile() || stat.size === 0 || stat.size > 20 * 1024 * 1024) {
      return { status: 'error', reason: '主输入图为空或超过 AI 参考图 20 MB 限制。' }
    }
    const bytes = await fs.readFile(realImage)
    const digest = createHash('sha256').update(bytes).digest('hex')
    if (path.basename(file, path.extname(file)) !== digest) throw new Error('image digest mismatch')
    const mime = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : undefined
    if (!mime) throw new Error('unsupported image')
    return { status: 'available', reason: '已提供一张主输入图作为设计参考。', file, digest, imageDataUrl: `data:${mime};base64,${bytes.toString('base64')}` }
  } catch {
    return { status: 'error', reason: '主输入图文件缺失、被修改或不可读取；本次仅使用模型截图。' }
  }
}

export async function evaluationFingerprint(root: string, fileName: string | undefined, frontYaw: number, reference: PrimaryReference, model: string, calibrationCases: unknown) {
  let modelStamp: string | undefined
  if (fileName && path.basename(fileName) === fileName && !/[\\/]/.test(fileName)) {
    try {
      const stat = await fs.stat(path.join(gen3dModelsDir(root), fileName))
      modelStamp = `${stat.size}:${stat.mtimeMs}`
    } catch { modelStamp = undefined }
  }
  return modelStamp ? createHash('sha256').update(JSON.stringify({
    rules: galleryRulesVersion, fileName, modelStamp, frontYaw, reference: reference.digest ?? reference.status, model, calibrationCases,
  })).digest('hex') : undefined
}
