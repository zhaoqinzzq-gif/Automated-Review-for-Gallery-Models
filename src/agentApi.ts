export const localAgentOrigin = (import.meta.env.VITE_LOCAL_AGENT_URL || (import.meta.env.DEV ? window.location.origin : 'http://127.0.0.1:8766')).replace(/\/$/, '')
export const evaluationProxyUrl = 'https://garden.tripolabs.com/seed/gen3d-eval-control/api/comet'
const evaluationSessionUrl = 'https://garden.tripolabs.com/seed/gen3d-eval-control/api/session'

export type AgentHealth = { ok?: boolean; service?: string; version?: string; aiProxyUrl?: string; aiProxyAuth?: string; protocolVersion?: number; capabilities?: string[] }
type EvaluationSession = { accessToken: string; expiresAt: number }
let session: EvaluationSession | undefined
let pendingSession: Promise<EvaluationSession> | undefined

export function agentUrl(path: string) {
  if (/^https?:\/\//i.test(path)) return path
  return `${localAgentOrigin}${path.startsWith('/') ? path : `/${path}`}`
}

export function hasOwnEvaluationProxy(health: AgentHealth) {
  return health.ok === true && health.service === 'gen3d-local-agent' && health.aiProxyUrl === evaluationProxyUrl && health.aiProxyAuth === 'garden-login' && (health.protocolVersion ?? 0) >= 3 && ['bounded-review-v1', 'material-audit-v1', 'native-responses-v1', 'model-storage-v1', 'material-appeal-v4.2'].every(capability => health.capabilities?.includes(capability))
}

export async function readAgentHealth() {
  const response = await fetch(agentUrl('/health'), { cache: 'no-store', signal: AbortSignal.timeout(6000) })
  if (!response.ok) throw new Error('本地组件未就绪')
  return response.json() as Promise<AgentHealth>
}

async function evaluationAccess() {
  if (session && session.expiresAt > Date.now() + 60000) return session
  pendingSession ??= (async () => {
    let response: Response
    try { response = await fetch(evaluationSessionUrl, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20000) }) }
    catch { throw new Error('无法确认 Garden 登录。请在浏览器中登录 Garden，并从 Garden 打开测评页面后重试。') }
    const body = await response.json() as { ok?: boolean; accessToken?: string; expiresAt?: number; error?: { message?: string } }
    if (!response.ok || !body.ok || typeof body.accessToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.accessToken) || typeof body.expiresAt !== 'number') {
      throw new Error(body.error?.message || '请先登录 Garden，再刷新页面开始测评。')
    }
    session = { accessToken: body.accessToken, expiresAt: body.expiresAt }
    return session
  })()
  try { return await pendingSession } finally { pendingSession = undefined }
}

export async function agentFetch(path: string, init?: RequestInit) {
  const pathname = new URL(agentUrl(path)).pathname
  const isEvaluation = !import.meta.env.DEV && init?.method === 'POST' && ['/api/inspect-asset', '/api/evaluate-gallery'].includes(pathname)
  let headers = init?.headers
  if (isEvaluation) {
    const health = await readAgentHealth()
    if (!hasOwnEvaluationProxy(health)) throw new Error('请安装本地组件 1.4.0 或更新版本后再测评，以支持模型存储设置和当前 0.87 吸引力规则。')
    const access = await evaluationAccess()
    headers = new Headers(init?.headers)
    headers.set('X-Gen3D-Proxy-Token', access.accessToken)
  }
  const response = await fetch(agentUrl(path), { ...init, headers, signal: init?.signal ?? AbortSignal.timeout(240000) })
  if (isEvaluation && response.status === 401) session = undefined
  return response
}
