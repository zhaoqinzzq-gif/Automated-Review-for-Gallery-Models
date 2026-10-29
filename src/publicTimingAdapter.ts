/** Public-source build: no owner-only instrumentation, persistence or HTTP requests. */
export type PublicTimingHandle = {
  progress(stage: string): void
  finish(status: 'success' | 'failed', details?: { actualModel?: string; note?: string }): void
}
export function startLocalTiming(_input: unknown): PublicTimingHandle | undefined {
  return undefined
}
