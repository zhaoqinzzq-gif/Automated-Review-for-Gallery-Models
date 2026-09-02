import type { GalleryEvaluation, GalleryGate, GalleryVisualType } from './galleryEvaluation'

export interface CalibrationCase {
  id: string
  modelId: string
  prompt: string
  visual: GalleryVisualType
  fileName?: string
  manualScore?: number
  issueTag?: string
  aiScore?: number
  aiAppealScore?: number
  aiGate?: GalleryGate
  aiGrade?: GalleryEvaluation['grade']
  aiIssueSummary?: string
  aiIssueTags?: string[]
  note?: string
  createdAt: string
  updatedAt: string
}

export interface CalibrationCaseSeed {
  modelId: string
  prompt: string
  visual: GalleryVisualType
  fileName?: string
  manualScore?: number
  issueTag?: string
  aiScore?: number
  aiAppealScore?: number
  aiGate?: GalleryGate
  aiGrade?: GalleryEvaluation['grade']
  aiIssueSummary?: string
  aiIssueTags?: string[]
  note?: string
}

const storageKey = 'gen3d-eval-calibration-cases-v2'
const legacyStorageKeys = ['gen3d-eval-calibration-cases-v1']
const maxCases = 80

function clampScore(value: number) {
  return Math.max(0, Math.min(1, value))
}

function isVisualType(value: unknown): value is GalleryVisualType {
  return value === 'hard-surface'
    || value === 'character'
    || value === 'organic'
    || value === 'vehicle'
    || value === 'prop'
}

function normalizeString(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeTags(value: unknown) {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))]
    : []
}

function normalizeScore(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? clampScore(value) : undefined
}

function sanitizeCalibrationCase(value: unknown): CalibrationCase | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const modelId = normalizeString(candidate.modelId)
  const prompt = normalizeString(candidate.prompt)
  const visual = candidate.visual
  if (!modelId || !prompt || !isVisualType(visual)) return null
  const now = new Date().toISOString()
  return {
    id: normalizeString(candidate.id) || `CAL-${modelId}`,
    modelId,
    prompt,
    visual,
    fileName: normalizeString(candidate.fileName) || undefined,
    manualScore: normalizeScore(candidate.manualScore),
    issueTag: normalizeString(candidate.issueTag) || undefined,
    aiScore: normalizeScore(candidate.aiScore),
    aiAppealScore: normalizeScore(candidate.aiAppealScore),
    aiGate: typeof candidate.aiGate === 'string' ? candidate.aiGate as GalleryGate : undefined,
    aiGrade: typeof candidate.aiGrade === 'string' ? candidate.aiGrade as GalleryEvaluation['grade'] : undefined,
    aiIssueSummary: normalizeString(candidate.aiIssueSummary) || undefined,
    aiIssueTags: normalizeTags(candidate.aiIssueTags),
    note: normalizeString(candidate.note) || undefined,
    createdAt: normalizeString(candidate.createdAt) || now,
    updatedAt: normalizeString(candidate.updatedAt) || now,
  }
}

export function loadCalibrationCases(): CalibrationCase[] {
  if (typeof window === 'undefined') return []
  try {
    for (const legacyKey of legacyStorageKeys) window.localStorage.removeItem(legacyKey)
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(sanitizeCalibrationCase)
      .filter((item): item is CalibrationCase => item !== null)
      .filter((item) => typeof item.manualScore === 'number' || Boolean(item.issueTag))
      .slice(0, maxCases)
  } catch {
    return []
  }
}

export function saveCalibrationCases(cases: CalibrationCase[]) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(storageKey, JSON.stringify(cases.slice(0, maxCases)))
}

export function upsertCalibrationCase(cases: CalibrationCase[], seed: CalibrationCaseSeed): CalibrationCase[] {
  const now = new Date().toISOString()
  const existingIndex = cases.findIndex((item) => item.modelId === seed.modelId)
  const base = existingIndex >= 0 ? cases[existingIndex] : {
    id: `CAL-${seed.modelId}`,
    modelId: seed.modelId,
    prompt: seed.prompt,
    visual: seed.visual,
    createdAt: now,
    updatedAt: now,
  } satisfies CalibrationCase
  const merged: CalibrationCase = {
    ...base,
    prompt: seed.prompt ?? base.prompt,
    visual: seed.visual ?? base.visual,
    fileName: seed.fileName ?? base.fileName,
    manualScore: normalizeScore(seed.manualScore) ?? base.manualScore,
    issueTag: seed.issueTag ?? base.issueTag,
    aiScore: normalizeScore(seed.aiScore) ?? base.aiScore,
    aiAppealScore: normalizeScore(seed.aiAppealScore) ?? base.aiAppealScore,
    aiGate: seed.aiGate ?? base.aiGate,
    aiGrade: seed.aiGrade ?? base.aiGrade,
    aiIssueSummary: seed.aiIssueSummary ?? base.aiIssueSummary,
    aiIssueTags: seed.aiIssueTags ? normalizeTags(seed.aiIssueTags) : base.aiIssueTags,
    note: seed.note ?? base.note,
    updatedAt: now,
  }
  const next = existingIndex >= 0 ? [...cases] : [merged, ...cases]
  if (existingIndex >= 0) next[existingIndex] = merged
  return next.slice(0, maxCases)
}

export function selectCalibrationCases(
  cases: CalibrationCase[],
  input: { modelId: string; prompt: string; visual: GalleryVisualType; fileName?: string; issueTag?: string },
  limit = 6,
) {
  const prompt = input.prompt.trim().toLowerCase()
  const fileName = input.fileName?.trim().toLowerCase() ?? ''
  return [...cases]
    .filter((item) => item.modelId !== input.modelId && (typeof item.manualScore === 'number' || Boolean(item.issueTag)))
    .sort((left, right) => {
      const leftScore =
        (left.visual === input.visual ? 4 : 0)
        + (input.issueTag && left.issueTag === input.issueTag ? 6 : 0)
        + (fileName && left.fileName?.toLowerCase() === fileName ? 2 : 0)
        + (prompt && left.prompt.toLowerCase().includes(prompt) ? 1 : 0)
      const rightScore =
        (right.visual === input.visual ? 4 : 0)
        + (input.issueTag && right.issueTag === input.issueTag ? 6 : 0)
        + (fileName && right.fileName?.toLowerCase() === fileName ? 2 : 0)
        + (prompt && right.prompt.toLowerCase().includes(prompt) ? 1 : 0)
      if (leftScore !== rightScore) return rightScore - leftScore
      return right.updatedAt.localeCompare(left.updatedAt)
    })
    .slice(0, limit)
}

export function formatCalibrationCasesForPrompt(cases: CalibrationCase[]) {
  if (!cases.length) return 'No calibration cases were supplied.'
  return cases.map((item, index) => {
    const manual = typeof item.manualScore === 'number' ? item.manualScore.toFixed(2) : 'n/a'
    const aiScore = typeof item.aiScore === 'number' ? item.aiScore.toFixed(2) : 'n/a'
    const appeal = typeof item.aiAppealScore === 'number' ? item.aiAppealScore.toFixed(2) : 'n/a'
    const aiTags = item.aiIssueTags?.length ? item.aiIssueTags.join(',') : 'n/a'
    const note = item.note ? ` | note=${item.note}` : ''
    return `${index + 1}. id=${item.modelId} | visual=${item.visual} | manual=${manual} | ai=${aiScore} | appeal=${appeal} | flag=${item.issueTag ?? 'none'} | gate=${item.aiGate ?? 'n/a'} | issues=${aiTags}${note}`
  }).join('\n')
}
