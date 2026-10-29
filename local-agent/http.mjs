import fs from 'node:fs'
import path from 'node:path'

export function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}
export async function readBody(req, max = 48 * 1024 * 1024) {
  const chunks = []; let size = 0
  for await (const chunk of req) { size += chunk.length; if (size > max) throw new Error('Request body too large'); chunks.push(chunk) }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
const mime = { '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.fbx': 'application/octet-stream', '.obj': 'text/plain', '.mtl': 'text/plain', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }
export function serveFile(req, res, root, relative, modelOnly = false) {
  if (!['GET', 'HEAD'].includes(req.method)) return sendJson(res, 405, { error: 'GET required' })
  if (relative.includes('\\') || relative.split('/').some(part => part.startsWith('.')) || relative.includes(':')) return sendJson(res, 403, { error: 'Forbidden' })
  let file = path.resolve(root, relative)
  if (!file.startsWith(path.resolve(root) + path.sep)) return sendJson(res, 403, { error: 'Forbidden' })
  let stat
  try {
    file = fs.realpathSync(file)
    if (!file.startsWith(fs.realpathSync(root) + path.sep)) throw new Error('Outside root')
    stat = fs.statSync(file)
  } catch { return sendJson(res, 404, { error: 'Not found' }) }
  const extension = path.extname(file).toLowerCase()
  if (!stat.isFile() || !mime[extension] || (modelOnly && ['.html', '.js', '.css', '.svg'].includes(extension))) return sendJson(res, 404, { error: 'Not found' })
  const headers = { 'Content-Type': mime[extension], 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }
  let start = 0, end = stat.size - 1, status = 200
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (!match || (!match[1] && !match[2])) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end() }
    start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]))
    end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end() }
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`; headers['Content-Length'] = end - start + 1
  }
  res.writeHead(status, headers)
  if (req.method === 'HEAD' || stat.size === 0) return res.end()
  const stream = fs.createReadStream(file, { start, end })
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res)
}
