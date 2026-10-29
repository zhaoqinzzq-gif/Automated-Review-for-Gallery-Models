import type { GalleryEvaluation } from './galleryEvaluation'
import type { AsIsClassification, AsIsFinding } from './asIsClassification'

export type WorkspaceQueue = 'untested' | 'rejected' | 'review' | 'passed'
export type NavigableModel = { id: string; prompt: string; fileName?: string; modelUrl: string }
export const modelKey = (row: NavigableModel) => row.fileName || row.modelUrl
export function readableModelName(value: string) {
  const clean = value.replace(/^z[\s_-]*tripo[\s_-]+[a-f\d]{8}[\s_-]+/i, '').replace(/\.(glb|gltf|fbx|obj)$/i, '').trim()
  return clean || value
}
export function matchesModelQuery(row: NavigableModel, query: string) {
  const haystack = `${row.id} ${row.prompt} ${row.fileName ?? ''}`.toLocaleLowerCase()
  return query.trim().toLocaleLowerCase().split(/\s+/).every(word => haystack.includes(word))
}
/** Sort a copy by the original appeal value. Invalid/missing scores go last; ties keep their order. */
export function sortByAppealDescending<T>(rows: readonly T[], appeal: (row: T) => unknown): T[] {
  const score = (row: T) => {
    const value = appeal(row)
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : -1
  }
  return [...rows].sort((a,b) => score(b) - score(a))
}
export function resolveWorkspaceSelection<T extends NavigableModel>(rows: T[], selectedFile: string, page: number, pageSize: number) {
  const selectedIndex = rows.findIndex(row => modelKey(row) === selectedFile)
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const visiblePage = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) + 1 : Math.max(1, Math.min(pages, page))
  const pageRows = rows.slice((visiblePage - 1) * pageSize, visiblePage * pageSize)
  return { pages, visiblePage, pageRows, selected: selectedIndex >= 0 ? rows[selectedIndex] : pageRows[0] }
}
export function queueForDecision(decision: string): WorkspaceQueue {
  return decision === 'REJECT' ? 'rejected' : decision === 'PASS' ? 'passed' : 'review'
}
const navigationKey = 'gen3d-workspace-navigation-v1'
export function readWorkspaceNavigation(): { file: string; queue: WorkspaceQueue } {
  try {
    const value = JSON.parse(window.localStorage.getItem(navigationKey) ?? '{}')
    return { file: typeof value.file === 'string' ? value.file : '', queue: ['untested','rejected','review','passed'].includes(value.queue) ? value.queue : 'untested' }
  } catch { return { file: '', queue: 'untested' } }
}
export function rememberWorkspaceNavigation(file: string, queue: WorkspaceQueue) {
  try { window.localStorage.setItem(navigationKey, JSON.stringify({ file, queue })) } catch { /* Storage disabled; selection still works in memory. */ }
}
export function formatEvaluationTime(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return '时间未记录'
  return new Intl.DateTimeFormat('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date(value))
}
/** Display only: never infer impact from prose or change the classifier. */
export function issueAcceptance(evaluation: GalleryEvaluation, classification: AsIsClassification | null | undefined, issue: { region: string; category?: string }, status: 'confirmed' | 'uncertain'): AsIsFinding | undefined {
  const matching = evaluation.policyDecision?.findings.filter(f => f.status === status && f.region === issue.region && (!issue.category || f.category === issue.category)) ?? []
  if (matching.length !== 1) return undefined
  return classification?.findings.find(f => f.findingId === matching[0].findingId)
}
export function acceptancePresentation(finding?: AsIsFinding, uncertain = false) {
  switch (finding?.acceptability) {
    case 'unacceptable': return { label:'不可接受', rank:0, tone:'reject' }
    case 'borderline': return { label:'接受度待判断', rank:1, tone:'review' }
    case 'unresolved': return { label:'已见异常待确认', rank:1, tone:'review' }
    case 'acceptable': return { label:'原样可接受', rank:3, tone:'accepted' }
    case 'not_observed': return { label:'观察范围记录', rank:4, tone:'neutral' }
    default: return { label:uncertain ? '待确认' : '已确认问题', rank:2, tone:'neutral' }
  }
}
export function conciseDecisionReason(classification: AsIsClassification | null | undefined, fallback: string): string {
  if (!classification) return fallback
  if (classification.material?.action === 'reject') return classification.material.reason
  if (classification.decision === 'REJECT') {
    const confirmed = classification.findings.find(f=>classification.supportingFindingIds.includes(f.findingId))
    return confirmed ? `${confirmed.region}：${confirmed.summary}` : classification.reasons[0] ?? fallback
  }
  if (classification.decision === 'REVIEW') {
    const visible = classification.findings.find(f=>['borderline','unresolved'].includes(f.acceptability))
    if (visible) return `${visible.region}：${visible.summary}`
    if (classification.material?.action === 'review') return classification.material.reason
    if (classification.appeal && !classification.appeal.eligible) return classification.appeal.reason
  }
  return classification.reasons[0] ?? fallback
}
