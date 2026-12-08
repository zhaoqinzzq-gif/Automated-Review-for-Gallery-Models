import type { FromEvaluationWorker, ToEvaluationWorker } from './evaluationWorkerProtocol'
// This entry intentionally has no runtime imports: acknowledge startup before loading the renderer graph.
const send = (message: FromEvaluationWorker) => postMessage(message)
let started = false
let runtime: typeof import('./modelEvaluationRuntime') | undefined
const heartbeat = setInterval(() => send({ type: 'heartbeat' }), 5000)
addEventListener('message', async (event: MessageEvent<ToEvaluationWorker>) => {
  const message = event.data
  if (message.type === 'ping') { send({ type: 'pong' }); return }
  if (message.type === 'api-result') { runtime?.receiveEvaluationResponse(message); return }
  if (started) { send({ type: 'error', message: 'Worker already owns a model' }); return }
  started = true
  try {
    send({ type: 'progress', stage: '加载独立测评代码', at: Date.now() })
    runtime = await import('./modelEvaluationRuntime')
    send({ type: 'runtime-ready' })
    const result = await runtime.evaluateModel(message.input)
    send({ type: 'result', result })
  } catch (error) { send({ type: 'error', message: error instanceof Error ? error.message : 'Worker evaluation failed' }) }
  finally { clearInterval(heartbeat) }
})
send({ type: 'ready' })
