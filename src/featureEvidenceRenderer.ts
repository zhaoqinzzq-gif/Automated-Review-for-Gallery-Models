import type { GalleryIssueEvidence, GalleryVisualType } from './galleryEvaluation'
import type { LocalInspectionEvidence } from './localInspection'
import { inspectionTargetToIssue } from './localInspection'
import { createIssueEvidenceImages } from './modelEvidenceRenderer'
import type { IssueScreenshot } from './issueEvidence'
import type { FeaturePlan } from './featureInspection'

export async function createFeatureBoard(screenshot: IssueScreenshot, test?: FeaturePlan['diagnosticTest']) {
  const channels = [
    { label: 'DETAIL', source: screenshot.detail },
    { label: 'BASE COLOR (unlit)', source: screenshot.baseColor },
    { label: 'GEOMETRY (no normal map)', source: screenshot.geometry },
    ...(screenshot.normalOnly ? [{ label: 'NORMAL RELIEF (gray)', source: screenshot.normalOnly }, { label: 'WITHOUT NORMAL (material)', source: screenshot.withoutNormal }] : []),
  ].filter((channel) => channel.source && (test !== 'color_isolation' || ['DETAIL', 'BASE COLOR (unlit)'].includes(channel.label)) && (test !== 'registration' || !channel.label.startsWith('WITHOUT NORMAL')))
  const cellWidth = 512
  const imageHeight = 384
  const labelHeight = 28
  const canvas = document.createElement('canvas')
  canvas.width = cellWidth * 2
  canvas.height = (imageHeight + labelHeight) * Math.ceil(channels.length / 2)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#161b22'
  context.fillRect(0, 0, canvas.width, canvas.height)
  for (const [index, channel] of channels.entries()) {
    const image = new Image()
    image.src = channel.source!
    await image.decode()
    const left = (index % 2) * cellWidth
    const top = Math.floor(index / 2) * (imageHeight + labelHeight)
    context.fillStyle = '#ffffff'
    context.font = '15px sans-serif'
    context.fillText(channel.label, left + 10, top + 23)
    const scale = Math.min(cellWidth / image.naturalWidth, imageHeight / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    context.drawImage(image, left + (cellWidth - width) / 2, top + labelHeight + (imageHeight - height) / 2, width, height)
  }
  return canvas.toDataURL('image/jpeg', .88)
}

export async function createFeatureEvidence(url: string, visual: GalleryVisualType, targets: LocalInspectionEvidence[]) {
  const requests = targets.flatMap((target) => (target.finding?.featurePlans ?? []).map((plan) => ({ target, plan })))
  const captures: GalleryIssueEvidence[] = []
  for (let offset = 0; offset < requests.length; offset += 12) {
    captures.push(...await createIssueEvidenceImages(url, visual, requests.slice(offset, offset + 12).map(({ target, plan }) => ({ ...inspectionTargetToIssue(target), screenshot: target.screenshot?.camera ? { ...target.screenshot, status: 'unlocated', defectBounds: plan.bounds } : { status: 'error', note: '缺少特征所在的实际机位，不能生成特写。' } })), {}))
  }
  const evidence = await Promise.all(requests.map(async ({ target, plan }, index) => {
    const screenshot = captures[index].screenshot ? { ...captures[index].screenshot!, note: '待核验特征；沿原始实际机位重渲染，定位不代表确认缺陷。' } : undefined
    return { targetId: target.id, ...plan, screenshot, board: screenshot?.status === 'ready' ? await createFeatureBoard(screenshot, plan.diagnosticTest) : undefined }
  }))
  return targets.map((target) => ({ ...target, initialFinding: target.finding, features: evidence.filter((feature) => feature.targetId === target.id).map(({ targetId: _targetId, ...feature }) => feature), featureReviewComplete: false }))
}
