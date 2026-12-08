export const observationBudgetVersion = '2026-10-21-bounded-v1'
export const observationLimits = Object.freeze({ planning: 1, normal: 8, opening: 2, scoring: 1, normalTargets: 4, perTarget: 2, total: 12, timeoutMs: 120000 })
// Submission and result retrieval each have their own local deadline.
// The upstream AI deadline remains 120s; this guard also includes local transport.
export const observationTransportTimeoutMs = observationLimits.timeoutMs + 45000
export type ObservationPool = 'planning' | 'normal' | 'opening' | 'scoring'
export type ObservationBudget = { version: string; limits: typeof observationLimits; used: Record<ObservationPool, number>; requests: Array<{ pool: ObservationPool; targetId?: string; stage: string; status: 'started' | 'success' | 'error'; message?: string }> }
export function createObservationBudget(): ObservationBudget {
  return { version: observationBudgetVersion, limits: observationLimits, used: { planning: 0, normal: 0, opening: 0, scoring: 0 }, requests: [] }
}
export function claimObservationRequest(budget: ObservationBudget, pool: ObservationPool, stage: string, targetId?: string) {
  if (budget.used[pool] >= budget.limits[pool] || Object.values(budget.used).reduce((a,b)=>a+b,0) >= budget.limits.total) throw new Error('本轮该类观察请求已达上限')
  budget.used[pool]++
  const request: ObservationBudget['requests'][number] = { pool, stage, targetId, status: 'started' }
  budget.requests.push(request)
  return request
}
