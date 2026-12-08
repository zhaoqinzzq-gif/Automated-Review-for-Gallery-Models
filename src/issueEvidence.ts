export type IssueEvidenceView = 'hero' | 'front' | 'left' | 'right' | 'back' | 'detail' | 'focus'

export interface IssueLocation {
  view: IssueEvidenceView
  x: number
  y: number
  width: number
  height: number
}

export interface IssueScreenshot {
  cameraClipping?: import('./evidenceCameraClipping.ts').EvidenceClipping
  evidenceFraming?: 'region'
  regionCamera?: InspectionCamera
  evidenceScope?: 'global' | 'local'
  viewName?: IssueEvidenceView
  modelUrl?: string
  lighting?: 'studio' | 'inspection'
  status: 'ready' | 'unlocated' | 'error'
  note: string
  location?: IssueLocation
  crop?: IssueLocation
  overview?: string
  detail?: string
  geometry?: string
  width?: number
  height?: number
  baseColor?: string
  normalOnly?: string
  withoutNormal?: string
  camera?: InspectionCamera
  source?: 'original' | 'adjusted'
  defectBounds?: ImageBounds
  comparison?: 'detail' | 'geometry' | 'baseColor' | 'normalOnly' | 'withoutNormal'
  adjustment?: { yaw: number; pitch: number; anchor: number[]; triangle: number; mesh: string }
}

export type ImageBounds = { x: number; y: number; width: number; height: number }
export type InspectionCamera = {
  position: number[]; quaternion: number[]; up: number[]
  fov: number; aspect: number; near: number; far: number
  view?: { fullWidth: number; fullHeight: number; offsetX: number; offsetY: number; width: number; height: number }
}

const views: IssueEvidenceView[] = ['hero', 'front', 'left', 'right', 'back', 'detail', 'focus']

export const issueLocationSchema = {
  type: 'array',
  maxItems: 1,
  items: {
    type: 'object', additionalProperties: false,
    required: ['view', 'x', 'y', 'width', 'height'],
    properties: {
      view: { type: 'string', enum: views },
      x: { type: 'number', minimum: 0, maximum: 1 },
      y: { type: 'number', minimum: 0, maximum: 1 },
      width: { type: 'number', minimum: 0, maximum: 1 },
      height: { type: 'number', minimum: 0, maximum: 1 },
    },
  },
}

export function normalizeIssueLocations(value: unknown, evidenceViews: unknown): IssueLocation[] {
  if (!Array.isArray(value) || !Array.isArray(evidenceViews)) return []
  for (const entry of value.slice(0, 1)) {
    if (!entry || typeof entry !== 'object') continue
    const candidate = entry as Record<string, unknown>
    if (!views.includes(candidate.view as IssueEvidenceView) || !evidenceViews.includes(candidate.view)) continue
    const coordinates = [candidate.x, candidate.y, candidate.width, candidate.height]
    if (!coordinates.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1)) continue
    const { x, y, width, height } = candidate as unknown as IssueLocation
    if (width < 0.005 || height < 0.005 || x + width > 1.001 || y + height > 1.001) continue
    return [{ view: candidate.view as IssueEvidenceView, x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) }]
  }
  return []
}

export function paddedIssueLocation(location: IssueLocation, mode: 'inspection' | 'defect' = 'inspection'): IssueLocation {
  const width = Math.min(1, mode === 'inspection' ? Math.max(location.width * 1.4, 0.12) : location.width * 1.12)
  const height = Math.min(1, mode === 'inspection' ? Math.max(location.height * 1.4, 0.12) : location.height * 1.12)
  return {
    view: location.view,
    x: Math.max(0, Math.min(1 - width, location.x + location.width / 2 - width / 2)),
    y: Math.max(0, Math.min(1 - height, location.y + location.height / 2 - height / 2)),
    width,
    height,
  }
}

export function defectLocationFromCrop(value: unknown, screenshot: IssueScreenshot): IssueLocation | undefined {
  const crop = screenshot.crop ?? (screenshot.location ? paddedIssueLocation(screenshot.location) : undefined)
  if (!crop || !value || typeof value !== 'object') return undefined
  const bounds = normalizeIssueLocations([{ ...value, view: crop.view }], [crop.view])[0]
  if (!bounds) return undefined
  return {
    view: crop.view,
    x: crop.x + bounds.x * crop.width,
    y: crop.y + bounds.y * crop.height,
    width: bounds.width * crop.width,
    height: bounds.height * crop.height,
  }
}

export function issueRenderSize(location: IssueLocation) {
  const aspect = location.width * 720 / (location.height * 460)
  return aspect >= 1
    ? { width: 1024, height: Math.max(1, Math.round(1024 / aspect)) }
    : { width: Math.max(1, Math.round(1024 * aspect)), height: 1024 }
}

export const issueLocalizationInstructions = [
  'For each issue return locations with at most ONE bounding box in the clearest supplied MODEL RENDER (never the input reference). Use view matching evidenceViews. Coordinates are normalized to the full image: x/y are top-left from 0 to 1; width/height are box size, NOT bottom-right coordinates. x+width and y+height must be <=1. Include the affected feature and a little neighboring structure, not the whole object. Return [] if you cannot reliably locate the concern; never guess coordinates just to satisfy the schema.',
  'The application will re-render this image region at higher resolution from exactly the same camera. Current model evidence is 720x460; apparent blur may be caused by small projected size, antialiasing, lighting or screenshot resolution, not damaged texture. If the supplied images cannot distinguish these causes, record design_intent_uncertain with a concrete question for close-up inspection instead of a confirmed texture-blur hard failure. Localization and enlarged images are supporting evidence, not a second independent defect or an automatic rejection.',
].join('\n')
