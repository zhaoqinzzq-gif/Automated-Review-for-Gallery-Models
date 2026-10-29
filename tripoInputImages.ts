import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import type { InputImageInfo } from './src/viewCalibration.ts'

export type InputImagesResult = {
  inputImageFiles: string[]
  inputImageStatus: 'ready' | 'unavailable' | 'error'
  inputImageMessage?: string
  inputImages?: InputImageInfo[]
  inputImageSchemaVersion?: number
  inputImageKind?: 'single' | 'multiview'
}

type ImageSource = {
  generate_image?: string[]
  generate_image_object?: Array<{ url?: string; key?: string; image_source?: string }>
}

export function describeInputImage(rawUrl: string, sourceIndex: number, official: boolean): Omit<InputImageInfo, 'file'> {
  const originalName = decodeURIComponent(new URL(rawUrl).pathname.split('/').pop() || '')
  const match = official ? originalName.match(/^multiview_([0-3])_/i) : null
  return { sourceIndex, originalName, officialIndex: match ? Number(match[1]) : undefined, view: 'unknown', viewSource: 'unknown' }
}

export function selectPrimaryInputImage(record?: Partial<InputImagesResult>) {
  const primary = record?.inputImages?.find((image) => image.sourceIndex === 0)
  const file = record?.inputImages?.length ? primary?.file : record?.inputImageFiles?.[0]
  return { inputImages: primary ? [primary] : [], inputImageFiles: file ? [file] : [] }
}

function defaultJwt(yaml: string) {
  const profile = yaml.match(/^( +)default:[ \t]*\r?$/m)
  if (!profile) return ''
  const fields: string[] = []
  for (const line of yaml.slice(profile.index! + profile[0].length).split(/\r?\n/)) {
    if (!line.trim()) continue
    if (line.length - line.trimStart().length <= profile[1].length) break
    fields.push(line)
  }
  return fields.join('\n').match(/^\s*jwt:[ \t]*["']?([^\s"']+)["']?[ \t]*$/m)?.[1] || ''
}

function imageExtension(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return '.jpg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return '.webp'
  throw new Error('输入图下载结果不是 PNG、JPEG 或 WebP。')
}

export async function downloadInputImages(projectId: string, operatorId: string | undefined, modelDir: string): Promise<InputImagesResult> {
  const temporaryPaths: string[] = []
  try {
    let jwt = ''
    try { jwt = defaultJwt(await fs.readFile(path.join(os.homedir(), '.tripo', 'credentials.yaml'), 'utf8')) } catch { jwt = '' }
    if (!jwt) throw new Error('输入图获取失败：默认 Tripo 账号未登录，请登录后重新导入以补齐。')
    let response: Response
    try {
      response = await fetch(`https://api.tripo3d.ai/v2/studio/project/detail/v3/${encodeURIComponent(projectId)}`, {
        headers: { Authorization: `Bearer ${jwt}`, Origin: 'https://studio.tripo3d.ai' },
        redirect: 'error', signal: AbortSignal.timeout(30000),
      })
    } catch { throw new Error('输入图查询超时或网络错误，请重新导入重试。') }
    if (!response.ok) throw new Error(`输入图查询失败（HTTP ${response.status}），请检查账号登录状态与项目访问权限。`)
    type Operator = { operator_id?: string; image_to_model?: ImageSource; multiview_to_model?: ImageSource }
    const body = await response.json() as { code?: number; data?: { operator?: Operator }; operator?: Operator }
    if (!body || (body.code !== undefined && body.code !== 0)) throw new Error('项目详情接口未返回可用结果，输入图暂未获取。')
    const operator = (body.data || body).operator
    if (operatorId && operator?.operator_id !== operatorId) throw new Error('项目当前版本与已导入模型不同，暂不关联输入图，避免对应错误。')
    const source = operator?.multiview_to_model || operator?.image_to_model
    const inputImageKind = operator?.multiview_to_model ? 'multiview' : 'single'
    const direct = Array.isArray(source?.generate_image) ? source.generate_image : []
    const objects = Array.isArray(source?.generate_image_object) ? source.generate_image_object : []
    const primaryUrl = direct[0] || objects[0]?.url
    if (typeof primaryUrl !== 'string' || !primaryUrl) return { inputImageFiles: [], inputImages: [], inputImageStatus: 'unavailable', inputImageMessage: '该项目未提供可获取的第一张主输入图。' }
    const files: string[] = []
    const inputImages: InputImageInfo[] = []
    const allowedHosts = new Set(['tripo-data.rg1.data.tripo3d.com', 'tripo-data-public.rg1.data.tripo3d.com', 'tripo-public.tripo3d.ai'])
    for (const { rawUrl, index } of [{ rawUrl: primaryUrl, index: 0 }]) {
      const url = new URL(rawUrl)
      if (url.protocol !== 'https:' || url.port || url.username || url.password || !allowedHosts.has(url.hostname)) throw new Error('输入图域名尚未支持，本次未自动下载。')
      const download = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })
      if (!download.ok || !download.body) throw new Error(`输入图下载失败（HTTP ${download.status}），请重新导入重试。`)
      const limit = 50 * 1024 * 1024
      if (Number(download.headers.get('content-length')) > limit) {
        await download.body.cancel()
        throw new Error('输入图超过单张 50 MB 限制。')
      }
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of download.body) {
        size += chunk.byteLength
        if (size > limit) throw new Error('输入图超过单张 50 MB 限制。')
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const extension = imageExtension(bytes)
      const digest = createHash('sha256').update(bytes).digest('hex')
      const relativePath = `input-images/${digest}${extension}`
      const outputPath = path.join(modelDir, relativePath)
      await fs.mkdir(path.dirname(outputPath), { recursive: true })
      const temporaryPath = `${outputPath}.${randomUUID()}.tmp`
      temporaryPaths.push(temporaryPath)
      await fs.writeFile(temporaryPath, bytes, { flag: 'wx' })
      await fs.rename(temporaryPath, outputPath)
      files.push(relativePath)
      inputImages.push({ file: relativePath, ...describeInputImage(rawUrl, index, objects[index]?.image_source === 'generate') })
    }
    return { inputImageFiles: files, inputImages, inputImageKind, inputImageSchemaVersion: 3, inputImageStatus: 'ready', inputImageMessage: undefined }
  } catch (error) {
    const message = error instanceof Error && /^(输入图|项目当前|项目详情)/.test(error.message)
      ? error.message : '输入图获取失败，请重新导入重试；模型文件已保留。'
    return { inputImageFiles: [], inputImages: [], inputImageStatus: 'error', inputImageMessage: message }
  } finally {
    await Promise.all(temporaryPaths.map((file) => fs.rm(file, { force: true }).catch(() => undefined)))
  }
}
