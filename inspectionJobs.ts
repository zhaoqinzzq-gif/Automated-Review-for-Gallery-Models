import { createHash } from 'node:crypto'
import { observationTransportTimeoutMs } from './src/observationBudget.ts'

export type InspectionReply = { status: number; body: unknown }
type Job = {
  id: string; owner: string; digest: string; createdAt: number; finishedAt?: number
  controller: AbortController; reply?: InspectionReply; bytes: number; expired: boolean
}
export class InspectionJobError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export const inspectionJobLimits = Object.freeze({ active: 24, entries: 16384, resultBytes: 32 * 1024 * 1024, retentionMs: 600000, tombstoneMs: 3600000, runtimeMs: observationTransportTimeoutMs })
/** In-memory, bounded results. A lost reply never authorizes a second AI execution. */
export class InspectionJobs {
  private jobs = new Map<string, Job>()
  private bytes = 0
  private now: () => number
  constructor(now = Date.now) { this.now = now }
  private prune() {
    const now = this.now()
    for (const [id, job] of this.jobs) {
      if (job.finishedAt === undefined) continue
      if (now - job.finishedAt > inspectionJobLimits.retentionMs) this.dropResult(job)
      if (now - job.finishedAt > inspectionJobLimits.tombstoneMs) this.jobs.delete(id)
    }
  }
  private dropResult(job: Job) {
    this.bytes -= job.bytes; job.bytes = 0; job.reply = undefined; job.expired = true
  }
  private find(id: string, owner: string) {
    const job = this.jobs.get(id)
    if (!job || job.owner !== owner) throw new InspectionJobError(404, '本地评审任务不存在或服务已重启；未自动重发 AI 请求。')
    return job
  }
  private snapshot(job: Job) {
    if (job.expired) throw new InspectionJobError(410, '本地评审结果已释放或过期；未自动重发 AI 请求。')
    return { ok: true, job: { id: job.id, state: job.finishedAt === undefined ? 'running' : 'completed', createdAt: job.createdAt, finishedAt: job.finishedAt }, ...(job.reply ? { response: job.reply } : {}) }
  }
  submit(id: string, owner: string, payload: string, execute: (signal: AbortSignal) => Promise<InspectionReply>) {
    this.prune()
    const digest = createHash('sha256').update(payload).digest('hex')
    const previous = this.jobs.get(id)
    if (previous) {
      const job = this.find(id, owner)
      if (job.digest !== digest) throw new InspectionJobError(409, '相同任务编号不能提交不同证据。')
      return this.snapshot(job)
    }
    if (this.jobs.size >= inspectionJobLimits.entries || [...this.jobs.values()].filter(job => job.finishedAt === undefined).length >= inspectionJobLimits.active) {
      throw new InspectionJobError(429, '本地评审任务容量已满；本次未发起 AI 请求。')
    }
    const controller = new AbortController()
    const job: Job = { id, owner, digest, createdAt: this.now(), controller, bytes: 0, expired: false }
    this.jobs.set(id, job)
    const timeout = setTimeout(() => controller.abort(new Error('本地评审任务通信期限已到；LLM 单次返回上限仍为120秒。')), inspectionJobLimits.runtimeMs)
    timeout.unref?.()
    // execute starts synchronously so its model-storage guard is held before POST returns.
    let execution: Promise<InspectionReply>
    try { execution = execute(controller.signal) } catch (error) { execution = Promise.reject(error) }
    void execution.catch(error => ({ status: 500, body: { ok: false, error: error instanceof Error ? error.message : '本地评审任务失败' } })).then(reply => {
      job.reply = controller.signal.aborted ? { status: 499, body: { ok: false, code: 'inspection_cancelled', error: '本地评审任务已取消；未自动重试。' } } : reply
      job.bytes = Buffer.byteLength(JSON.stringify(job.reply)); this.bytes += job.bytes
      job.finishedAt = this.now()
      for (const candidate of this.jobs.values()) {
        if (this.bytes <= inspectionJobLimits.resultBytes) break
        if (candidate.finishedAt !== undefined && !candidate.expired) this.dropResult(candidate)
      }
    }).finally(() => clearTimeout(timeout))
    return this.snapshot(job)
  }
  read(id: string, owner: string) { this.prune(); return this.snapshot(this.find(id, owner)) }
  release(id: string, owner: string, cancel: boolean) {
    this.prune()
    const job = this.find(id, owner)
    if (job.finishedAt !== undefined) this.dropResult(job)
    else if (cancel) job.controller.abort()
    return { ok: true }
  }
  dispose() { for (const job of this.jobs.values()) if (job.finishedAt === undefined) job.controller.abort() }
}

