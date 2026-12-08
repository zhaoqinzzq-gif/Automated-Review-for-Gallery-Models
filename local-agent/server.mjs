import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createAgentPlugins } from '../agentPlugins.ts'
import { gen3dModelsDir } from '../storagePaths.ts'
import { sendJson, readBody, serveFile } from './http.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const bundledWebRoot = path.join(here, 'web')
const port = Number(process.env.PORT || 8766)
const dataRoot = path.resolve(process.env.GEN3D_DATA_ROOT || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Gen3DEvalControl'))
process.env.GEN3D_AGENT_MODE = '1'
process.env.GEN3D_DATA_ROOT = dataRoot
process.env.TRIPO_ACCOUNT_CLI ||= path.resolve(root, 'runtime/win32-x64/tripo-account.exe')
process.env.COMETAPI_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.COMETAPI_API_KEY = 'local-agent-proxy'
const proxyUrl = 'https://garden.tripolabs.com/seed/gen3d-eval-control/api/comet'
for (const name of ['models', 'data', 'logs', 'run']) fs.mkdirSync(path.join(dataRoot, name), { recursive: true })
const allowedOrigins = new Set(['https://garden.tripolabs.com', ...(process.env.GEN3D_ALLOWED_ORIGINS || '').split(',').filter(Boolean)])
const routes = []
const pluginServer = { middlewares: { use(route, handler) { routes.push({ route, handler }) } } }
for (const plugin of createAgentPlugins(process.env)) if (typeof plugin.configureServer === 'function') plugin.configureServer(pluginServer)
function allowedOrigin(origin) {
  if (!origin) return true
  if (allowedOrigins.has(origin)) return true
  try { const url = new URL(origin); return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname) } catch { return false }
}
async function proxyResponses(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: { message: 'POST required' } })
  const accessToken = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1]
  if (!accessToken) return sendJson(res, 401, { error: { message: '请登录 Garden 后重新开始测评。' } })
  const body = await readBody(req)
  if (typeof body.model !== 'string' || !Array.isArray(body.input) || !body.input.length || body.stream === true) return sendJson(res, 400, { error: { message: 'Invalid Responses request' } })
  const controller = new AbortController()
  const cancel = () => { if (!res.writableEnded) controller.abort() }
  res.once('close', cancel)
  try {
    // Preserve vision inputs, strict JSON schemas, reasoning and max_output_tokens.
    const upstream = await fetch(proxyUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-comet-path': '/responses', Authorization: 'Bearer ' + accessToken }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(125000)]) })
    const payload = await upstream.json()
    if (!upstream.ok) return sendJson(res, upstream.status, { error: payload.error || { message: 'AI service failed' } })
    return sendJson(res, 200, payload)
  } finally { res.removeListener('close', cancel) }
}
const stopToken = crypto.randomBytes(32).toString('hex')
const statePath = path.join(dataRoot, 'run', `agent-${port}.json`)
const server = http.createServer(async (req, res) => {
  try {
    const hostHeader = req.headers.host || ''
    if (![`${'127.0.0.1'}:${port}`, `localhost:${port}`].includes(hostHeader)) return sendJson(res, 403, { error: 'Invalid host' })
    if (!allowedOrigin(req.headers.origin)) return sendJson(res, 403, { error: 'Origin not allowed' })
    if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin') }
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET,HEAD,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Gen3D-Proxy-Token, X-Model-Storage-Client, X-Model-Storage-Token', 'Access-Control-Max-Age': '600' }); return res.end() }
    let pathname = decodeURIComponent(new URL(req.url || '/', `http://127.0.0.1:${port}`).pathname)
    if (pathname.startsWith('/seed/gen3d-eval-control/')) pathname = pathname.slice('/seed/gen3d-eval-control'.length)
    if (pathname === '/health' || pathname === '/api/health') return sendJson(res, 200, { ok: true, service: 'gen3d-local-agent', version: '1.6.0', aiProxyUrl: proxyUrl, aiProxyAuth: 'garden-login', protocolVersion: 3, capabilities: ['models', 'tripo', 'evaluation', 'view-calibration', 'bounded-review-v1', 'material-audit-v1', 'native-responses-v1', 'model-storage-v1', 'material-appeal-v4.2', 'animation-import-v1', 'evidence-appeal-v6'] })
    if (pathname === '/api/agent/shutdown') {
      if (req.method !== 'POST' || req.headers.origin || req.headers['x-agent-stop'] !== stopToken) return sendJson(res, 403, { error: 'Forbidden' })
      sendJson(res, 200, { ok: true }); setTimeout(shutdown, 50); return
    }
    if (pathname === '/v1/responses') {
      if (req.headers.origin) return sendJson(res, 403, { error: 'Internal route' })
      return await proxyResponses(req, res)
    }
    if (pathname === '/models/manifest.json') {
      const route = routes.find(item => item.route === '/models/manifest.json')
      if (route) { req.url = req.url || '/'; await route.handler(req, res); return }
    }
    const route = routes.find(item => pathname === item.route)
    if (route) { const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''; req.url = '/' + query; await route.handler(req, res); return }
    if (pathname.startsWith('/models/')) return serveFile(req, res, gen3dModelsDir(root), pathname.slice(8), true)
    if (pathname === '/' || pathname === '/index.html' || pathname === '/favicon.svg' || pathname === '/icons.svg' || pathname.startsWith('/assets/')) return serveFile(req, res, bundledWebRoot, pathname === '/' ? 'index.html' : pathname.slice(1))
    return sendJson(res, 404, { error: 'Not found' })
  } catch (error) { if (!res.headersSent) sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : 'Agent request failed' }); else res.destroy() }
})
server.requestTimeout = 360000
function shutdown() { try { if (JSON.parse(fs.readFileSync(statePath, 'utf8')).pid === process.pid) fs.unlinkSync(statePath) } catch {} server.close(); server.closeAllConnections(); process.exit(0) }
server.on('error', error => { console.error(error.message); process.exitCode = 1 })
server.listen(port, '127.0.0.1', () => { fs.writeFileSync(statePath, JSON.stringify({ pid: process.pid, port, token: stopToken }), { mode: 0o600 }); console.log(`Gen3D Local Agent ready at http://127.0.0.1:${port}`) })
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown)
