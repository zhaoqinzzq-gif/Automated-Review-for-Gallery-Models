import type { GalleryEvaluation } from './galleryEvaluation.ts'
import type { InspectionTarget } from './localInspection.ts'

export function localViewTargets(evaluation?: GalleryEvaluation): InspectionTarget[] {
  const targets = evaluation?.inspectionTargets ?? evaluation?.localReview?.targets ?? []
  return targets.map((target) => {
    const finding = evaluation?.localReview?.targets.find((entry) => entry.id === target.id)?.finding
    const issue = finding?.result === 'confirmed' ? evaluation?.issues[finding.issueIndex] : undefined
    if (!finding?.defectLocation || !issue) return target
    return { ...target, region: issue.region, locations: [finding.defectLocation], rationale: '使用已有二次复核的精确缺陷框定位三维表面；不重新判分。' }
  })
}
