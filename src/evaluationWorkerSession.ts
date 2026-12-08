import { observationTransportTimeoutMs } from './observationBudget.ts'
import { EvaluationWorkerMonitor, workerLivenessLimits } from './evaluationWorkerMonitor.ts'
import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
import type { FromEvaluationWorker, ToEvaluationWorker } from './evaluationWorkerProtocol'
type Transport = (path: string, init?: RequestInit) => Promise<Response>
/** One worker, one model, one result; terminal errors never replay a billable request. */
export function startEvaluationWorkerSession(worker: Worker, input: AiGalleryJudgeInput, request: Transport) {
  let cancel = () => {}
  const result = new Promise<AiGalleryJudgeResult>((resolve, reject) => {
    const monitor = new EvaluationWorkerMonitor(performance.now())
    const requests = new Map<number, AbortController>()
    let settled = false, submitted = false
    const post = (message: ToEvaluationWorker) => { if (!settled) worker.postMessage(message) }
    const finish = (error?: Error, value?: AiGalleryJudgeResult) => {
      if (settled) return
      settled = true; clearInterval(watchdog)
      for (const controller of requests.values()) controller.abort()
      requests.clear()
      worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null
      worker.terminate()
      if (error) reject(error); else resolve(value!)
    }
    cancel = () => finish(new Error('Evaluation worker released'))
    const watchdog = setInterval(() => {
      const action = monitor.check(performance.now())
      if (action.error) finish(action.error)
      else if (action.ping) { try { post({ type: 'ping' }) } catch { finish(new Error('无法联系独立执行器；本轮未自动重试')) } }
    }, workerLivenessLimits.tickMs)
    worker.onerror = event => { event.preventDefault(); finish(new Error('独立执行器异常（' + monitor.stage + '）：' + (event.message || '脚本启动或执行失败'))) }
    worker.onmessageerror = () => finish(new Error('独立执行器消息无法解析（' + monitor.stage + '）'))
    worker.onmessage = async (event: MessageEvent<FromEvaluationWorker>) => {
      if (settled) return
      const message = event.data
      monitor.received(performance.now())
      if (message.type === 'ready') {
        if (submitted) return
        submitted = true
        monitor.received(performance.now(), 'loading', '加载独立测评代码')
        input.onProgress?.(monitor.stage)
        const { onProgress: _onProgress, ...serializable } = input
        try { post({ type: 'start', input: serializable }) } catch (error) { finish(error instanceof Error ? error : new Error('Unable to start worker')) }
        return
      }
      if (message.type === 'runtime-ready') { monitor.received(performance.now(), 'running', '独立执行器已就绪'); input.onProgress?.(monitor.stage); return }
      if (message.type === 'heartbeat' || message.type === 'pong') return
      if (message.type === 'progress') { monitor.received(performance.now(), undefined, message.stage); input.onProgress?.(message.stage); return }
      if (message.type === 'result') { finish(undefined, message.result); return }
      if (message.type === 'error') { finish(new Error(message.message)); return }
      if (message.type === 'api-abort') { requests.get(message.id)?.abort(); requests.delete(message.id); return }
      if (message.path !== '/api/inspect-asset' || typeof message.body !== 'string' || requests.has(message.id)) { finish(new Error('非法执行器请求')); return }
      const controller = new AbortController(); requests.set(message.id, controller)
      const timeout = setTimeout(() => controller.abort(), observationTransportTimeoutMs)
      try {
        const response = await request(message.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: message.body, signal: controller.signal })
        const text = await response.text()
        if (!settled) post({ type: 'api-result', id: message.id, status: response.status, text })
      } catch (error) { if (!settled) post({ type: 'api-result', id: message.id, error: error instanceof Error ? error.message : 'AI request failed' }) }
      finally { clearTimeout(timeout); requests.delete(message.id) }
    }
  })
  return { result, cancel: () => cancel() }
}
