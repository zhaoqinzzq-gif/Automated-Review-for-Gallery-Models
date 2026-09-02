import type { GalleryEvaluation, GalleryVisualType } from './galleryEvaluation'
import type { CalibrationCase } from './calibrationCases'
import { createModelEvidenceImages } from './modelEvidenceRenderer'
import { evidenceViews } from './modelViews'

export interface AiGalleryJudgeInput {
  id: string
  prompt: string
  visual: GalleryVisualType
  modelUrl: string
  judgeModel?: string
  fileName?: string
  textureCount?: number
  materialCount?: number
  uvMeshCount?: number
  meshCount?: number
  forceRefresh?: boolean
  calibrationCases?: CalibrationCase[]
}

export interface AiGalleryJudgeResult {
  evaluation: GalleryEvaluation
  model: string
}

async function validateEvidenceImages(images: Record<string, string>) {
  for (const view of evidenceViews) {
    const source = images[view]
    if (!source?.startsWith('data:image/jpeg;base64,') || source.length < 2_000) {
      throw new Error(`Evidence capture failed for ${view}: empty or invalid image`)
    }
    const image = new Image()
    image.src = source
    await image.decode()
    if (image.naturalWidth < 640 || image.naturalHeight < 400) {
      throw new Error(`Evidence capture failed for ${view}: unexpected image size`)
    }
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 40
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error(`Evidence capture failed for ${view}: image validation unavailable`)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let luminanceSum = 0
    let luminanceSquareSum = 0
    for (let index = 0; index < pixels.length; index += 4) {
      const luminance = pixels[index] * 0.2126 + pixels[index + 1] * 0.7152 + pixels[index + 2] * 0.0722
      luminanceSum += luminance
      luminanceSquareSum += luminance * luminance
    }
    const pixelCount = pixels.length / 4
    const mean = luminanceSum / pixelCount
    const deviation = Math.sqrt(Math.max(0, luminanceSquareSum / pixelCount - mean * mean))
    if (mean < 4 || deviation < 2) {
      throw new Error(`Evidence capture failed for ${view}: blank or context-lost image`)
    }
  }
}

async function captureEvidenceWithRetry(input: AiGalleryJudgeInput) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const images = await createModelEvidenceImages(input.modelUrl, input.visual)
      await validateEvidenceImages(images)
      return images
    } catch (error) {
      lastError = error
      if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 300))
    }
  }
  throw new Error(`Evidence capture failed after retry: ${lastError instanceof Error ? lastError.message : 'unknown render error'}`)
}

export async function runAiGalleryJudge(input: AiGalleryJudgeInput): Promise<AiGalleryJudgeResult> {
  const images = await captureEvidenceWithRetry(input)
  const response = await fetch('/api/evaluate-gallery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: input.id,
        prompt: input.prompt,
        visual: input.visual,
        model: input.judgeModel,
        fileName: input.fileName,
        textureCount: input.textureCount,
        materialCount: input.materialCount,
        uvMeshCount: input.uvMeshCount,
        meshCount: input.meshCount,
        forceRefresh: input.forceRefresh,
        calibrationCases: input.calibrationCases ?? [],
        evidenceImages: evidenceViews.map((view) => ({
          view,
          imageDataUrl: images[view],
      })),
    }),
  })
  const payload = await response.json().catch(() => null) as null | {
    ok?: boolean
    error?: string
    evaluation?: GalleryEvaluation
    model?: string
  }
  if (!response.ok || !payload?.ok || !payload.evaluation) {
    throw new Error(payload?.error ?? `AI Judge request failed (${response.status})`)
  }
  return {
    evaluation: payload.evaluation,
    model: payload.model ?? 'configured-model',
  }
}
