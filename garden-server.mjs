import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { providerConfig } from './garden-provider.mjs'

const serviceVersion = '1.4.0'
const port = Number(process.env.PORT || 8000)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'dist')
const prefix = '/seed/gen3d-eval-control'
const configuredProvider = providerConfig()
const cometKey = configuredProvider.key
const cometBase = configuredProvider.base
const maximumBodyBytes = 48 * 1024 * 1024
const requestsPerMinute = 180
const rateBuckets = new Map()
const sessions = new Map()
const sessionLifetimeMs = 10 * 60 * 1000
const gardenAuthUrl = 'https://garden.tripolabs.com/api/auth/me'
const tokenDigest = token => crypto.createHash('sha256').update(token).digest('hex')

function getSession(req) {
  const header = req.headers.authorization || ''
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header)?.[1]
  if (!token) return null
  const session = sessions.get(tokenDigest(token))
  if (!session || session.expiresAt <= Date.now()) return null
  return session
}
async function createSession(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { message: 'GET required' } })
  if (req.headers.origin && req.headers.origin !== 'https://garden.tripolabs.com') return sendJson(res, 403, { ok: false, error: { message: 'Origin not allowed' } })
  if (isRateLimited(req)) return sendJson(res, 429, { ok: false, error: { message: 'Sign-in check rate limit reached' } })
  const headers = { Accept: 'application/json' }
  if (typeof req.headers.cookie === 'string') headers.Cookie = req.headers.cookie
  if (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer gdn_')) headers.Authorization = req.headers.authorization
  if (!headers.Cookie && !headers.Authorization) return sendJson(res, 401, { ok: false, error: { message: '请先使用内部账号登录 Garden，再刷新此页面。' } })
  try {
    const response = await fetch(gardenAuthUrl, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) return sendJson(res, response.status === 401 || response.status === 403 ? 401 : 502, { ok: false, error: { message: 'Garden 登录已失效或暂不可用，请重新登录后重试。' } })
    const user = await response.json()
    if (!user || !['string', 'number'].includes(typeof user.id) || !user.name) return sendJson(res, 401, { ok: false, error: { message: '无法确认 Garden 内部账号身份。' } })
    const now = Date.now()
    for (const [key, value] of sessions) if (value.expiresAt <= now) sessions.delete(key)
    if (sessions.size >= 10000) return sendJson(res, 503, { ok: false, error: { message: 'Sign-in capacity reached; retry later' } })
    const token = crypto.randomBytes(32).toString('base64url')
    const expiresAt = now + sessionLifetimeMs
    sessions.set(tokenDigest(token), { userId: String(user.id), expiresAt })
    return sendJson(res, 200, { ok: true, accessToken: token, expiresAt, project: 'gen3d-eval-control' })
  } catch { return sendJson(res, 502, { ok: false, error: { message: '暂时无法验证 Garden 登录，请稍后重试。' } }) }
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/zip', '.zip': 'application/zip', '.sha256': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' }

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(JSON.stringify(payload))
}
function isRateLimited(req, userId) {
  const now = Date.now()
  for (const [key, value] of rateBuckets) if (now - value.start >= 60000) rateBuckets.delete(key)
  const client = userId ? `user:${userId}` : `ip:${String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim()}`
  const value = rateBuckets.get(client) || { start: now, count: 0 }
  value.count += 1
  rateBuckets.set(client, value)
  return value.count > requestsPerMinute
}
async function readBody(req) {
  if (Number(req.headers['content-length']) > maximumBodyBytes) { const error = new Error('Evidence request exceeds 48 MB'); error.status = 413; throw error }
  const chunks = []; let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > maximumBodyBytes) { const error = new Error('Evidence request exceeds 48 MB'); error.status = 413; throw error }
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { const error = new Error('Invalid JSON body'); error.status = 400; throw error }
}
function sanitizeProviderError(payload, fallback) {
  const raw = payload?.error?.message || payload?.message || fallback
  return String(raw).split(cometKey).join('[redacted]').slice(0, 600)
}
async function proxyComet(req, res, modelsOnly = false) {
  const expectedMethod = modelsOnly ? 'GET' : 'POST'
  if (req.method !== expectedMethod) return sendJson(res, 405, { ok: false, error: { message: `${expectedMethod} required` } })
  const session = getSession(req)
  if (!session) return sendJson(res, 401, { ok: false, error: { message: 'Garden 测评会话已失效，请刷新页面并使用内部账号登录后重试。' } })
  const upstreamPath = modelsOnly ? '/models' : String(req.headers['x-comet-path'] || '/responses')
  if (!['/models','/responses','/chat/completions'].includes(upstreamPath) || (!modelsOnly && upstreamPath === '/models')) return sendJson(res, 400, { ok: false, error: { message: 'Unsupported AI request path' } })
  if (!cometKey) return sendJson(res, 503, { ok: false, error: { message: 'Configure COMETAPI_API_KEY in this Garden project' } })
  if (isRateLimited(req, session.userId)) { res.setHeader('Retry-After', '60'); return sendJson(res, 429, { ok: false, error: { message: 'Request limit reached; please retry later' } }) }
  let body
  if (!modelsOnly) {
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { ok: false, error: { message: 'application/json required' } })
    body = await readBody(req)
    if (!body || typeof body.model !== 'string' || !body.model.trim() || body.model.length > 128 || !(upstreamPath === '/responses' ? Array.isArray(body.input) && body.input.length : Array.isArray(body.messages) && body.messages.length)) return sendJson(res, 400, { ok: false, error: { message: 'model and nonempty input/messages are required' } })
    if (body.stream === true) return sendJson(res, 400, { ok: false, error: { message: 'Streaming is not supported by this evaluation proxy' } })
  }
  const controller = new AbortController()
  const cancel = () => { if (!res.writableEnded) controller.abort() }
  res.once('close', cancel)
  try {
    const upstream = await fetch(cometBase + upstreamPath, {
      method: expectedMethod,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cometKey}` },
      body: modelsOnly ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(300000)]),
    })
    let payload
    try { payload = await upstream.json() } catch { return sendJson(res, 502, { ok: false, error: { message: 'AI provider returned a non-JSON response' } }) }
    if (!upstream.ok) return sendJson(res, upstream.status, { ok: false, error: { message: sanitizeProviderError(payload, `AI provider request failed (HTTP ${upstream.status})`) } })
    if (modelsOnly) {
      if (!Array.isArray(payload.data)) return sendJson(res, 502, { ok: false, error: { message: 'Unexpected model catalog response' } })
      return sendJson(res, 200, { ok: true, provider: configuredProvider.provider, project: 'gen3d-eval-control', models: payload.data.flatMap(item => typeof item?.id === 'string' ? [item.id] : []) })
    }
    // After Garden identity validation, inject only this project's provider key. Do not forward client cookies or tokens to CometAPI.
    sendJson(res, 200, payload)
  } catch (error) {
    if (res.destroyed) return
    sendJson(res, 502, { ok: false, error: { message: error?.name === 'TimeoutError' ? 'AI request timed out' : 'Unable to reach configured AI provider' } })
  } finally { res.removeListener('close', cancel) }
}

function serveStatic(req, res, pathname) {
  if (!['GET', 'HEAD'].includes(req.method)) return sendJson(res, 405, { ok: false, error: { message: 'GET or HEAD required' } })
  if (pathname.includes('\\') || pathname.split('/').some(part => part.startsWith('.'))) return sendJson(res, 403, { ok: false, error: { message: 'Forbidden' } })
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  let file = path.resolve(root, relative)
  if (!file.startsWith(root + path.sep)) return sendJson(res, 403, { ok: false, error: { message: 'Forbidden' } })
  // Keep ZIP download URLs working when the upload contains the identical payload as .bin.
  const packageMatch = /^downloads\/(gen3d-eval-control-(?:windows-x64|macos-arm64)-\d+\.\d+\.\d+)\.zip$/.exec(relative)
  if (packageMatch && !fs.existsSync(file)) file = path.join(root, 'downloads', packageMatch[1] + '.bin')
  let stat
  try { stat = fs.statSync(file) } catch { return sendJson(res, 404, { ok: false, error: { message: 'Not found' } }) }
  if (!stat.isFile()) return sendJson(res, 404, { ok: false, error: { message: 'Not found' } })
  const headers = { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': stat.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' }
  if (packageMatch) headers['Content-Disposition'] = `attachment; filename="${packageMatch[1]}.zip"`
  let start = 0, end = stat.size - 1, status = 200
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (!match || (!match[1] && !match[2])) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end() }
    start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]))
    end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end() }
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`; headers['Content-Length'] = end - start + 1
  }
  res.writeHead(status, headers)
  if (req.method === 'HEAD' || !stat.size) return res.end()
  const stream = fs.createReadStream(file, { start, end })
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res)
}
const server = http.createServer(async (req, res) => {
  try {
    let pathname
    try { pathname = decodeURIComponent(new URL(req.url || '/', `http://127.0.0.1:${port}`).pathname) } catch { return sendJson(res, 400, { ok: false, error: { message: 'Invalid URL' } }) }
    if (pathname === prefix || pathname.startsWith(prefix + '/')) pathname = pathname.slice(prefix.length) || '/'
    if (pathname === '/api/health') return sendJson(res, 200, { ok: true, service: 'gen3d-eval-control-garden', version: serviceVersion, mode: 'node', aiProxy: { configured: Boolean(cometKey), path: '/api/comet', project: 'gen3d-eval-control', provider: configuredProvider.provider, baseHost: new URL(cometBase).hostname, keyVariable: configuredProvider.keyName, supportsResponses: true, requiresGardenLogin: true } })
    if (pathname === '/api/session') return await createSession(req, res)
    if (pathname === '/api/comet') return await proxyComet(req, res)
    if (pathname === '/api/comet/models') return await proxyComet(req, res, true)
    if (pathname.startsWith('/api/')) return sendJson(res, 404, { ok: false, error: { message: 'Not found' } })
    return serveStatic(req, res, pathname)
  } catch (error) {
    if (res.destroyed) return
    if (res.headersSent) return res.destroy()
    sendJson(res, error?.status || 500, { ok: false, error: { message: error?.status ? error.message : 'Garden request failed' } })
  }
})
server.requestTimeout = 360000
server.listen(port, '127.0.0.1', () => console.log(`Gen3D Garden ${serviceVersion} listening on ${port}; own API proxy configured=${Boolean(cometKey)}`))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); server.closeAllConnections(); process.exit(0) })
