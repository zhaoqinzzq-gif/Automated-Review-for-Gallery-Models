import { runAiGalleryJudge } from './aiGalleryJudge'
import { setWorkerAgentTransport } from './agentApi'
import type { FromEvaluationWorker, ToEvaluationWorker, EvaluationWorkerInput } from './evaluationWorkerProtocol'
const send = (message: FromEvaluationWorker) => postMessage(message)
let requestId = 0
const pending = new Map<number, { resolve: (response: Response) => void; reject: (error: Error) => void; dispose: () => void }>()
setWorkerAgentTransport((path, init) => new Promise((resolve, reject) => {
  if (path !== '/api/inspect-asset' || init?.method !== 'POST' || typeof init.body !== 'string') {
    reject(new Error('Unsupported worker API operation')); return
  }
  const id = ++requestId
  const abort = () => {
    const request = pending.get(id)
    if (!request) return
    pending.delete(id); request.dispose()
    send({ type: 'api-abort', id })
    reject(new Error(init.signal?.reason?.name === 'TimeoutError' ? '本地评审通信超时（提交或读取结果未完成）；LLM 单次返回上限仍为120秒。' : '本地评审任务已取消。'))
  }
  pending.set(id, { resolve, reject, dispose: () => init.signal?.removeEventListener('abort', abort) })
  init.signal?.addEventListener('abort', abort, { once: true })
  if (init.signal?.aborted) { abort(); return }
  send({ type: 'api', id, path, body: init.body })
}))
export function receiveEvaluationResponse(message: Extract<ToEvaluationWorker, {type: 'api-result'}>) {
  const request = pending.get(message.id)
  if (!request) return
  pending.delete(message.id); request.dispose()
  if (message.error) request.reject(new Error(message.error))
  else request.resolve(new Response(message.text, { status: message.status ?? 500, headers: { 'Content-Type': 'application/json' } }))
}
export async function evaluateModel(input: EvaluationWorkerInput) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('当前浏览器不支持独立后台渲染')
  return runAiGalleryJudge({ ...input, onProgress: stage => send({ type: 'progress', stage, at: Date.now() }) })
}
