import { requestInspectionJob } from './inspectionJobClient'
import { observationBudgetVersion, observationTransportTimeoutMs } from './observationBudget'
export const localAgentOrigin = (import.meta.env.VITE_LOCAL_AGENT_URL || (import.meta.env.DEV ? globalThis.location.origin : 'http://127.0.0.1:8766')).replace(/\/$/, '')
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
  return health.ok === true && health.service === 'gen3d-local-agent' && health.aiProxyUrl === evaluationProxyUrl && health.aiProxyAuth === 'garden-login' && (health.protocolVersion ?? 0) >= 3 && ['bounded-review-v1', 'material-audit-v1', 'native-responses-v1', 'model-storage-v1', 'material-appeal-v4.2', 'animation-import-v1', 'evidence-appeal-v6'].every(capability => health.capabilities?.includes(capability))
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

type AgentTransport = (path: string, init?: RequestInit) => Promise<Response>
let workerTransport: AgentTransport | undefined
/** Worker requests are relayed through the owning page; credentials never enter workers. */
export function setWorkerAgentTransport(transport: AgentTransport) {
  if (typeof document !== 'undefined') throw new Error('Worker transport is worker-only')
  workerTransport = transport
}
export async function agentFetch(path: string, init?: RequestInit) {
  if (workerTransport) return workerTransport(path, init)
  const pathname = new URL(agentUrl(path)).pathname
  const isImport = ['/api/tripo/animations', '/api/tripo/import'].includes(pathname)
  if (!import.meta.env.DEV && isImport) {
    const health = await readAgentHealth()
    if (!hasOwnEvaluationProxy(health)) throw new Error('本地组件已连接，但不支持当前模型/动画导入。请下载并安装 1.6.0 或更新版本，再重启组件；已有模型与测评记录会保留。')
  }
  const isEvaluation = !import.meta.env.DEV && init?.method === 'POST' && ['/api/inspect-asset', '/api/evaluate-gallery'].includes(pathname)
  let headers = init?.headers
  if (isEvaluation) {
    const health = await readAgentHealth()
    if (!hasOwnEvaluationProxy(health)) throw new Error('请安装本地组件 1.6.0 或更新版本后再测评，以支持当前 v6 证据计分、描边观察及 0.90 吸引力规则。')
    const access = await evaluationAccess()
    headers = new Headers(init?.headers)
    headers.set('X-Gen3D-Proxy-Token', access.accessToken)
  }
  // The local Demo opts in; published clients keep the existing agent protocol.
  // Avoid reparsing large evidence images on the UI thread; the server validates the flag.
  if (import.meta.env.DEV && pathname === '/api/inspect-asset' && init?.method === 'POST' && typeof init.body === 'string' && init.body.includes('"boundedReview":' + JSON.stringify(observationBudgetVersion))) {
    return requestInspectionJob(agentUrl(path), { ...init, headers, signal: init.signal ?? AbortSignal.timeout(observationTransportTimeoutMs) })
  }
  const response = await fetch(agentUrl(path), { ...init, headers, signal: init?.signal ?? AbortSignal.timeout(240000) })
  if (isImport && response.status === 404) throw new Error('本地组件缺少模型/动画导入接口。请安装 1.6.0 或更新版本并重启组件后重试。')
  if (isEvaluation && response.status === 401) session = undefined
  return response
}
