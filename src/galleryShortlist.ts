export const galleryShortlistStorageKey = 'gen3d-gallery-shortlist-v1'

export type GalleryCandidate = {
  key: string
  modelId: string
  name: string
  fileName?: string
  modelUrl: string
  addedAt: string
}
export type GalleryShortlist = { version: 1; candidates: GalleryCandidate[]; confirmedSignature: string | null; confirmedAt: string | null }
export const emptyGalleryShortlist = (): GalleryShortlist => ({ version: 1, candidates: [], confirmedSignature: null, confirmedAt: null })

/** A separate selection record: never write into evaluations or calibration data. */
export function parseGalleryShortlist(raw: string | null): GalleryShortlist {
  if (!raw) return emptyGalleryShortlist()
  const data = JSON.parse(raw) as GalleryShortlist
  if (data?.version !== 1 || !Array.isArray(data.candidates) ||
    !data.candidates.every(item => item && ['key', 'modelId', 'name', 'modelUrl', 'addedAt'].every(key => typeof item[key as keyof GalleryCandidate] === 'string') && item.key && (item.fileName === undefined || typeof item.fileName === 'string')) ||
    new Set(data.candidates.map(item => item.key)).size !== data.candidates.length ||
    !(data.confirmedSignature === null || typeof data.confirmedSignature === 'string') ||
    !(data.confirmedAt === null || typeof data.confirmedAt === 'string')) throw Error('待选库记录无法读取，原记录已保留。')
  return data
}

export function toggleGalleryCandidate(state: GalleryShortlist, candidate: GalleryCandidate): GalleryShortlist {
  const exists = state.candidates.some(item => item.key === candidate.key)
  return { ...emptyGalleryShortlist(), candidates: exists ? state.candidates.filter(item => item.key !== candidate.key) : [...state.candidates, candidate] }
}

export type GalleryUploadModel = GalleryCandidate & { evaluationAt: string; decision: string; fileSize?: number; updatedAt?: string }
export type GalleryUploadRequest = { version: 1; confirmedAt: string; models: GalleryUploadModel[] }
export type GalleryUploadResult = { status: 'not-configured'; message: string } | { status: 'completed'; uploadedKeys: string[] }
export interface GalleryUploadAdapter {
  available: boolean
  upload(request: GalleryUploadRequest): Promise<GalleryUploadResult>
}

/** Integration seam. Replace this adapter when a real Gallery service is available. No network requests today. */
export const galleryUploadAdapter: GalleryUploadAdapter = {
  available: false,
  async upload(_request) {
    return { status: 'not-configured', message: 'Gallery 上传暂未接入，待选名单已保留。' }
  },
}

/** Bind confirmation to membership AND the model/result revisions visible to the reviewer. */
export function gallerySelectionSignature(models: GalleryUploadModel[]): string {
  return JSON.stringify(models.map(model => [model.key, model.modelUrl, model.fileSize ?? null, model.updatedAt ?? null, model.evaluationAt, model.decision]))
}
