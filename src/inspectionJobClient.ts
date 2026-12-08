type JobEnvelope = { ok?: boolean; error?: string; job?: { id: string; state: string }; response?: { status: number; body: unknown } }
type Options = { fetch?: typeof fetch; pollMs?: number; requestTimeoutMs?: number }
function pause(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    const finish = () => { signal?.removeEventListener('abort', abort); resolve() }
    const timer = setTimeout(finish, ms)
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(signal?.reason ?? new Error('评审已取消')) }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  })
}
/** Short requests keep AI waiting out of the browser's per-origin HTTP connection pool. */
export async function requestInspectionJob(endpoint: string, init: RequestInit, options: Options = {}): Promise<Response> {
  const request = options.fetch ?? fetch
  const id = crypto.randomUUID()
  const url = new URL(endpoint)
  url.searchParams.set('transport', 'job-v1'); url.searchParams.set('id', id)
  const signal = init.signal
  const headers = new Headers(init.headers)
  const localTimeout = options.requestTimeoutMs ?? 15000
  const pollMs = options.pollMs ?? 900 + Math.random() * 300
  let submitted = false
  const communicate = async (method: 'POST' | 'GET') => {
    const deadline = AbortSignal.timeout(localTimeout)
    const response = await request(url.href, { method, headers, cache: 'no-store', body: method === 'POST' ? init.body : undefined, signal: signal ? AbortSignal.any([signal, deadline]) : deadline })
    const envelope = await response.json() as JobEnvelope
    if (!response.ok || envelope.ok !== true) throw new JobHttpError(envelope.error || '本地评审服务返回 ' + response.status)
    if (envelope.job?.id !== id || !['running', 'completed'].includes(envelope.job.state)) throw new JobHttpError('本地评审任务回执无效')
    if (envelope.job.state === 'completed' && (!envelope.response || !Number.isInteger(envelope.response.status) || envelope.response.status < 200 || envelope.response.status > 599)) throw new JobHttpError('本地评审结果回执不完整')
    return envelope
  }
  const cleanup = (cancel: boolean) => {
    const target = new URL(url)
    if (cancel) target.searchParams.set('cancel', '1')
    // No images/body and no user credentials copied into workers or log files.
    void request(target.href, { method: 'DELETE', headers, signal: AbortSignal.timeout(5000) }).catch(() => undefined)
  }
  const read = async () => {
    for (let attempt = 0; ; attempt++) {
      try { return await communicate('GET') }
      catch (error) {
        if (signal?.aborted || error instanceof JobHttpError) throw error
        // A read retry only retrieves the same job; it can never start another AI call.
        if (attempt >= 1) throw new Error('本地读取评审结果超时或连接失败；任务编号 ' + id + '，未自动重发 AI 请求。')
        await pause(pollMs, signal)
      }
    }
  }
  try {
    signal?.throwIfAborted()
    let envelope: JobEnvelope
    submitted = true
    try { envelope = await communicate('POST') }
    catch (error) {
      if (signal?.aborted || error instanceof JobHttpError) throw error
      // The POST may have reached the server. Recover by ID, NEVER resubmit.
      try { envelope = await read() }
      catch (recovery) {
        if (signal?.aborted) throw recovery
        throw new Error('本地提交评审任务后未能确认回执：' + (recovery instanceof Error ? recovery.message : '连接失败') + '；未自动重发 AI 请求。')
      }
    }
    while (envelope.job?.state === 'running') { await pause(pollMs, signal); envelope = await read() }
    const reply = envelope.response!
    cleanup(false)
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } })
  } catch (error) {
    if (submitted) cleanup(true)
    if (signal?.aborted) throw new Error(signal.reason?.name === 'TimeoutError' ? '本地评审通信超时（提交或读取结果未完成）；LLM 单次返回上限仍为120秒。' : '本地评审任务已取消。')
    throw error
  }
}
class JobHttpError extends Error {}
