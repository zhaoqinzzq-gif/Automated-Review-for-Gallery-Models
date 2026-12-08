import { evidenceCanvas, decodeEvidenceImage } from './evidenceCanvas'
import { assetProfile, assessmentPolicyVersion, type PolicyContext } from './assessmentPolicy'
import { inspectAssetForPolicy } from './modelEvidenceRenderer'
import { agentFetch } from './agentApi'
import type { GalleryEvaluation, GalleryVisualType } from './galleryEvaluation'
import type { CalibrationCase } from './calibrationCases'
import { createAdjustedInspectionImages, createIssueEvidenceImages, createModelEvidenceImages } from './modelEvidenceRenderer'
import { evidenceViews } from './modelViews'
import { ensureInspectionTargets, inspectionTargetToIssue, keepUnfinishedReviewSafe, type LocalInspectionEvidence } from './localInspection'
import { createFeatureEvidence } from './featureEvidenceRenderer'
import { createComputedInspectionImages } from './modelEvidenceRenderer'
import { observeIndependentChannels } from './observationClient'
import { acquireInspectionVisibility } from './visibilityClient'
import { runBoundedReview } from './boundedReviewClient'
import type { IssueScreenshot } from './issueEvidence'
import type { ModelView } from './modelViews'

export interface AiGalleryJudgeInput {
  policyContext?: PolicyContext
  assetVersion?: string
  triangleCount?: number
  id: string
  prompt: string
  visual: GalleryVisualType
  modelUrl: string
  judgeModel?: string
  reviewStrategy?: 'full' | 'focused' | 'efficient'
  fileName?: string
  textureCount?: number
  materialResources?: import('./materialResourceAudit.ts').MaterialResourceAudit
  materialCount?: number
  uvMeshCount?: number
  meshCount?: number
  frontYaw?: number
  forceRefresh?: boolean
  calibrationCases?: CalibrationCase[]
  onProgress?: (stage: string) => void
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
    const image = await decodeEvidenceImage(source)
    if (image.width < 640 || image.height < 400) {
      image.close()
      throw new Error(`Evidence capture failed for ${view}: unexpected image size`)
    }
    const canvas = evidenceCanvas(64, 40)
    const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!context) { image.close(); throw new Error(`Evidence capture failed for ${view}: image validation unavailable`) }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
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

async function captureEvidenceWithRetry(input: AiGalleryJudgeInput, screenshots?: Partial<Record<ModelView, IssueScreenshot>>) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const images = await createModelEvidenceImages(input.modelUrl, input.visual, screenshots)
      await validateEvidenceImages(images)
      return images
    } catch (error) {
      lastError = error
      if (attempt === 0) await new Promise((resolve) => globalThis.setTimeout(resolve, 300))
    }
  }
  throw new Error(`Evidence capture failed after retry: ${lastError instanceof Error ? lastError.message : 'unknown render error'}`)
}

export async function runAiGalleryJudge(input: AiGalleryJudgeInput): Promise<AiGalleryJudgeResult> {
  input.onProgress?.('本地检查面数与真实开放边界')
  const checked = await inspectAssetForPolicy(input.modelUrl,input.assetVersion)
  input = {...input, textureCount:checked.textureCount, materialResources:checked.materialResources, policyContext:{version:assessmentPolicyVersion,asset:assetProfile(checked.geometry.triangleCount,checked.geometry.meshCount,checked.textureCount),geometry:checked.geometry,materialResources:checked.materialResources}}
  input.onProgress?.('渲染全局证据')
  const screenshots: Partial<Record<ModelView, IssueScreenshot>> = {}
  const images = await captureEvidenceWithRetry(input, screenshots)
  const result = await runBoundedReview(input, images, screenshots)
  // Preserve the source diagnostic beside the AI verdict. No unconfirmed threshold or reclassification.
  return { ...result, evaluation: { ...result.evaluation, skinWeightAudit: checked.skinWeightAudit, rig: checked.rig } }
}

export async function runLegacyGalleryJudge(input: AiGalleryJudgeInput): Promise<AiGalleryJudgeResult> {
  input.onProgress?.('渲染全局证据')
  const images = await captureEvidenceWithRetry(input)
  const requestEvaluation = async (extra: Record<string, unknown> = {}): Promise<AiGalleryJudgeResult> => {
    const response = await agentFetch('/api/evaluate-gallery', {
      method: 'POST',
      signal: AbortSignal.timeout(360000),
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
        frontYaw: input.frontYaw,
        forceRefresh: input.forceRefresh,
        calibrationCases: input.calibrationCases ?? [],
        evidenceImages: evidenceViews.map((view) => ({
          view,
          imageDataUrl: images[view],
        })),
        ...extra,
        ...(extra.firstPass ? { firstPass: JSON.parse(JSON.stringify(extra.firstPass, (key, value) => ['screenshot', 'alternateScreenshot', 'supplementalEvidence', 'features'].includes(key) ? undefined : value)) } : {}),
      }),
    })
    const payload = await response.json().catch(() => null) as null | {
      ok?: boolean
      error?: string
      evaluation?: GalleryEvaluation
      model?: string
      repairEvaluation?: Record<string, unknown>
    }
    if (response.status === 422 && payload?.repairEvaluation && !extra.repairEvaluation) {
      input.onProgress?.('修正核验中的不完整证据记录')
      return requestEvaluation({ ...extra, repairEvaluation: payload.repairEvaluation, repairMessage: payload.error })
    }
    if (!response.ok || !payload?.ok || !payload.evaluation) {
      throw new Error(payload?.error ?? `AI Judge request failed (${response.status})`)
    }
    return { evaluation: payload.evaluation, model: payload.model ?? 'configured-model' }
  }
  input.onProgress?.('首轮分析与关键区域定位')
  const payload = await requestEvaluation()
  let evaluation = payload.evaluation
  const firstPass = evaluation
  if (!evaluation.localReview || !['completed', 'not_needed'].includes(evaluation.localReview.status)) {
    const targets = ensureInspectionTargets(evaluation.inspectionTargets, input.visual)
    evaluation = { ...evaluation, inspectionTargets: targets }
    let localEvidence: LocalInspectionEvidence[] = targets
    try {
      input.onProgress?.('关键区域高清重渲染')
      const captured = await createIssueEvidenceImages(input.modelUrl, input.visual, targets.map(inspectionTargetToIssue), images, 'inspection')
      localEvidence = targets.map((target, index) => ({ ...target, screenshot: captured[index].screenshot }))
      localEvidence = await createComputedInspectionImages(input.modelUrl, input.visual, localEvidence, input.onProgress)
      localEvidence = await acquireInspectionVisibility(localEvidence, { model: input.judgeModel, onProgress: input.onProgress }, async (target, adjustment) => {
        const result = await createAdjustedInspectionImages(input.modelUrl, [{ ...target, finding: { id: target.id, result: 'uncertain', textureObservation: '', geometryObservation: '', correspondenceObservation: '', rationale: adjustment.reason, issueIndex: -1, cameraAdjustment: adjustment } }], input.onProgress)
        if (result[0].alternateScreenshot?.status !== 'ready') throw new Error(result[0].adjustmentNote ?? '取景动作失败')
        return result[0].alternateScreenshot
      })
      const ready = localEvidence.filter((target) => target.applicability !== 'not_applicable' && target.screenshot?.status === 'ready')
      if (ready.length) {
        input.onProgress?.('独立观察颜色与形体，记录各部位')
        const observed = await observeIndependentChannels(ready, input.judgeModel)
        localEvidence = localEvidence.map((target) => ({ ...target, independentObservations: observed.observations.filter((record) => record.targetId === target.id) }))
        if (observed.errors.length) throw new Error(observed.errors.join('；'))
        input.onProgress?.('局部贴图与几何二次复核')
        const revised = await requestEvaluation({ stage: 'local_review', firstPass: evaluation, localEvidence: localEvidence.filter((target) => ready.some((item) => item.id === target.id)), forceRefresh: true })
        evaluation = revised.evaluation
        if (evaluation.localReview) {
          evaluation.localReview.targets = evaluation.localReview.targets.map((target) => ({ ...target, screenshot: target.screenshot ?? localEvidence.find((item) => item.id === target.id)?.screenshot }))
          localEvidence = evaluation.localReview.targets
          input.onProgress?.('按疑点选择验证通道与局部特写')
          localEvidence = await createFeatureEvidence(input.modelUrl, input.visual, localEvidence)
          if (localEvidence.some((target) => target.finding?.cameraAdjustment && target.screenshot?.camera)) {
            input.onProgress?.('针对质量疑点追加验证机位')
            localEvidence = await createAdjustedInspectionImages(input.modelUrl, localEvidence, input.onProgress)
          }
          evaluation = { ...evaluation, localReview: { ...evaluation.localReview, targets: localEvidence } }
          if (localEvidence.some((target) => target.features?.some((feature) => feature.screenshot?.status === 'ready') || target.alternateScreenshot?.status === 'ready') || localEvidence.every((target) => !target.finding?.featurePlans?.length)) {
            input.onProgress?.('核对实验结果、排除替代解释并评分')
            const final = await requestEvaluation({ stage: 'local_review', firstPass: evaluation, localEvidence: localEvidence.filter((target) => target.screenshot?.status === 'ready' && target.applicability !== 'not_applicable'), adjustmentPass: true, forceRefresh: true })
            evaluation = final.evaluation
          } else {
            evaluation = keepUnfinishedReviewSafe(evaluation, { ...evaluation.localReview!, status: 'partial', message: '未获得有效的特征特写或补充机位；保留原核查证据并转人工确认。' })
          }
        }
      } else {
        const notNeeded = targets.every((target) => target.applicability === 'not_applicable')
        evaluation = keepUnfinishedReviewSafe(evaluation, {
          status: notNeeded ? 'not_needed' : 'partial', message: notNeeded ? '已说明局部核查不适用的设计原因。' : '关键区域未可靠定位或截图失败；没有把未核查当作通过。',
          firstPass: { decision: firstPass.eligibilityDecision, score: firstPass.retentionProbability }, targets: localEvidence,
        })
      }
    } catch (error) {
      evaluation = keepUnfinishedReviewSafe(evaluation, {
        status: 'error', message: `局部复核未完成：${error instanceof Error ? error.message : '未知错误'}；保留首轮证据，未完成核查不能直接通过。`,
        firstPass: evaluation.localReview?.firstPass ?? { decision: firstPass.eligibilityDecision, score: firstPass.retentionProbability }, targets: localEvidence,
      })
    }
  }
  input.onProgress?.('整理局部证据与结果')
  try {
    const missing = evaluation.issues.map((issue, index) => ({ issue, index })).filter(({ issue }) => issue.screenshot?.status !== 'ready')
    const captures = await createIssueEvidenceImages(input.modelUrl, input.visual, missing.map(({ issue }) => issue), images)
    const issues = [...evaluation.issues]
    missing.forEach(({ index }, position) => { issues[index] = captures[position] })
    evaluation = { ...evaluation, issues }
  } catch (error) {
    evaluation = {
      ...evaluation,
      issues: evaluation.issues.map((issue) => issue.screenshot?.status === 'ready' ? issue : ({ ...issue, screenshot: { status: 'error', note: `局部截图不可用：${error instanceof Error ? error.message : '渲染失败'}，原始评分保留。` } })),
    }
  }
  return {
    evaluation,
    model: payload.model ?? 'configured-model',
  }
}
