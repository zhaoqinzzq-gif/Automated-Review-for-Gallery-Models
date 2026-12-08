import { agentFetch } from './agentApi'
import { EvaluationSlots, evaluationParallelism } from './evaluationSlots'
import { startEvaluationWorkerSession } from './evaluationWorkerSession'
import { developmentWorkerBundle } from './developmentWorkerBundle'
import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
export { evaluationParallelism }
const slots = new EvaluationSlots()
/** A lease owns a private JS realm and renderer; the slot remains held until the caller saves the result. */
export async function acquireEvaluationWorker() {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('当前浏览器不支持独立测评执行器，请使用支持 Web Worker / OffscreenCanvas 的浏览器')
  const slot = await slots.acquire()
  let released = false, started = false
  let cancel: (() => void) | undefined
  const release = () => {
    if (released) return
    released = true; cancel?.(); slot.release()
  }
  return {
    id: slot.id,
    async run(input: AiGalleryJudgeInput): Promise<AiGalleryJudgeResult> {
      if (started || released) throw new Error('Evaluation worker lease is not available')
      started = true
      input.onProgress?.('准备独立执行器代码')
      // All 12 slots share this preparation promise; no worker loads a separate module graph in dev.
      const bundled = import.meta.env.DEV ? await developmentWorkerBundle() : undefined
      if (released) throw new Error('Evaluation worker released before startup')
      input.onProgress?.('启动独立执行器')
      const worker = bundled
        ? new Worker(bundled, { type: 'module', name: 'model-evaluator-' + slot.id })
        : new Worker(new URL('./modelEvaluation.worker.ts', import.meta.url), { type: 'module', name: 'model-evaluator-' + slot.id })
      const session = startEvaluationWorkerSession(worker, input, agentFetch)
      cancel = session.cancel
      return session.result
    },
    release,
  }
}
