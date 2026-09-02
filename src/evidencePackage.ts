import { evidenceViews } from './modelViews'
import type { ModelView } from './modelViews'

export interface GalleryEvidencePackage {
  modelId: string
  prompt: string
  modelUrl: string
  renderPreset: 'tripo-gallery-v1'
  views: Array<{
    key: ModelView
    purpose: string
    visibleInUi: boolean
  }>
}

const viewPurposes: Record<ModelView, string> = {
  hero: 'gallery first impression, silhouette, overall appeal',
  front: 'front structure, face or primary detail, texture placement',
  left: 'left-side attachment continuity and side silhouette',
  right: 'right-side attachment continuity and side silhouette',
  back: 'back-side completion, hidden collapse, texture continuation',
  detail: 'close inspection for texture clarity and texture-to-mesh alignment',
  focus: 'critical close-up for face, key surface defects, or model-specific priority region',
}

const uiViews = new Set<ModelView>(['hero', 'front', 'back'])

export function createGalleryEvidencePackage(input: { modelId: string; prompt: string; modelUrl: string }): GalleryEvidencePackage {
  return {
    ...input,
    renderPreset: 'tripo-gallery-v1',
    views: evidenceViews.map((key) => ({
      key,
      purpose: viewPurposes[key],
      visibleInUi: uiViews.has(key),
    })),
  }
}
