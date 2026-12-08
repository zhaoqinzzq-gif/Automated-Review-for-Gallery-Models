/** Worker liveness is separate from the AI response deadline and total evaluation duration. */
export const workerLivenessLimits = Object.freeze({ startupMs: 180000, silenceMs: 180000, probeMs: 15000, schedulerGapMs: 30000, tickMs: 5000 })
export type WorkerPhase = 'boot' | 'loading' | 'running'
export class EvaluationWorkerMonitor {
  phase: WorkerPhase = 'boot'
  stage = '启动独立执行器'
  private phaseStarted: number
  private lastSignal: number
  private lastTick: number
  private probeAt: number | undefined
  constructor(now: number) { this.phaseStarted = this.lastSignal = this.lastTick = now }
  received(now: number, phase?: WorkerPhase, stage?: string) {
    this.lastSignal = now
    this.probeAt = undefined
    if (phase && phase !== this.phase) { this.phase = phase; this.phaseStarted = now }
    if (stage) this.stage = stage
  }
  check(now: number): { ping?: true; error?: Error } {
    const schedulerGap = now - this.lastTick
    this.lastTick = now
    // After sleep or a stalled page, let queued worker messages run before declaring it dead.
    if (schedulerGap > workerLivenessLimits.schedulerGapMs) {
      this.lastSignal = now
      if (this.phase !== 'running') this.phaseStarted = now
      this.probeAt = now
      return { ping: true }
    }
    if (this.probeAt !== undefined) {
      if (now - this.probeAt < workerLivenessLimits.probeMs) return {}
      const stage = this.phase === 'boot' ? '启动' : this.phase === 'loading' ? '加载测评代码' : this.stage
      return { error: new Error(`独立执行器失去响应（阶段：${stage}）；心跳中断后再次探测仍未回应。本轮未自动重试，避免重复收费。`) }
    }
    if (this.phase !== 'running' && now - this.phaseStarted >= workerLivenessLimits.startupMs) {
      return { error: new Error(`独立执行器${this.phase === 'boot' ? '启动' : '代码加载'}超过3分钟未完成；尚未进入模型测评，请检查本地脚本加载。本轮未自动重试。`) }
    }
    if (now - this.lastSignal >= workerLivenessLimits.silenceMs) {
      this.probeAt = now
      return { ping: true }
    }
    return {}
  }
}
