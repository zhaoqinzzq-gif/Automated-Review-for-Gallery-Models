import { agentFetch } from './agentApi'
import type { LocalInspectionEvidence } from './localInspection'
import { validateChannelObservation, type ChannelObservation, type ObservationMode } from './independentObservation.ts'

export async function observeIndependentChannels(targets: LocalInspectionEvidence[], model?: string, request: (path: string, init?: RequestInit) => Promise<Response> = agentFetch) {
  const modes: ObservationMode[] = ['color', 'relief']
  const results = await Promise.allSettled(modes.map(async (mode) => {
    const response = await request('/api/evaluate-gallery', {
      method: 'POST', signal: AbortSignal.timeout(210000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage: 'independent_observation', observationMode: mode, model,
        localEvidence: targets.map((target) => ({
          id: target.id, kind: target.kind, region: target.region,
          screenshot: { status: target.screenshot?.status, ...(mode === 'color'
            ? { baseColor: target.screenshot?.baseColor }
            : { geometry: target.screenshot?.geometry, normalOnly: target.screenshot?.normalOnly }) },
        })),
      }),
    })
    const payload = await response.json()
    if (!response.ok || !payload?.ok || !Array.isArray(payload.observations)) throw new Error(payload?.error ?? '独立观察失败')
    return validateChannelObservation({ targets: payload.observations.map((record: ChannelObservation) => ({
      ...record, observations: record.observations.map((item) => ({ ...item, bounds: item.bounds ? [item.bounds] : [] })),
    })) }, mode, targets)
  }))
  const observations = results.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
  const errors = results.flatMap((result, index) => result.status === 'rejected' ? [`${modes[index]}: ${result.reason instanceof Error ? result.reason.message : '观察失败'}`] : [])
  return { observations, errors }
}
