export type InvalidTripoProjectInput = { input: string; reason: string }
export type ParsedTripoProjects = {
  projectIds: string[]
  invalid: InvalidTripoProjectInput[]
  duplicateCount: number
}

const projectIdPattern = /^[a-zA-Z0-9_-]{1,200}$/
const uuidPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
const urlIdSuffix = /(?:^|-)([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})$/i
const officialHost = 'studio.tripo3d.ai'
const separators = /[,;，；、]+/

function unwrap(value: string) {
  return value.replace(/^[<([{"'`“‘（【]+/, '').replace(/[>)\]}"'`”’）】,;，；、。]+$/, '')
}

function looksLikeUrl(value: string) {
  return /^[a-z][a-z\d+.-]*:/i.test(value) || /^(?:\/\/|www\.|studio\.tripo3d\.ai\/)/i.test(value)
}

function splitInputs(text: string) {
  // Rich-text/Markdown copies often contain the URL twice (label and destination).
  // Keep only the destination, never extract IDs from arbitrary labels or query values.
  const plain = text
    .replace(/!?\[[^\]\r\n]*\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^\r\n]*?["'])?\s*\)/g, ' $1 ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/🌐/gu, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/\r?\n/).filter((line) => !/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)).join('\n')
    .replace(/\|/g, ' ')
  return plain.split(/\s+/u).flatMap((chunk) => {
    const value = unwrap(chunk)
    // Commas/semicolons in a URL query or fragment are URL data, not more model IDs.
    if (looksLikeUrl(value) && /[?#]/.test(value)) return value ? [value] : []
    return value.split(separators).map(unwrap).filter(Boolean)
  })
}

function extractProjectId(input: string): { projectId: string } | { reason: string } {
  if (projectIdPattern.test(input)) return { projectId: input }
  if (!looksLikeUrl(input)) return { reason: '请输入 Project ID 或 Tripo 官网模型链接。' }
  let url: URL
  try { url = new URL(/^studio\.tripo3d\.ai\//i.test(input) ? `https://${input}` : input) }
  catch { return { reason: '链接格式不正确，请粘贴完整的官网模型链接。' } }
  if (!['https:', 'http:'].includes(url.protocol) || url.hostname !== officialHost || url.port || url.username || url.password) {
    return { reason: '仅支持 studio.tripo3d.ai 的 http / https 官网模型链接。' }
  }
  const match = /^\/(?:3d-model|workspace\/generate)\/([^/]+)\/?$/.exec(url.pathname)
  if (!match) return { reason: '链接应为 /3d-model/… 或 /workspace/generate/… 模型页面；列表页不包含模型 ID。' }
  let projectId: string
  try { projectId = decodeURIComponent(match[1]) }
  catch { return { reason: '链接中的模型 ID 编码无效。' } }
  // Model titles are optional SEO prefixes; only the final UUID is an import ID.
  const idMatch = /^[a-zA-Z0-9_-]+$/.test(projectId) ? urlIdSuffix.exec(projectId) : null
  if (!idMatch) return { reason: '链接末尾没有有效的模型 UUID。' }
  return { projectId: idMatch[1] }
}

/** Parse locally only. No URL is fetched and query/fragment values never reach the CLI. */
export function parseTripoProjectInputs(text: string): ParsedTripoProjects {
  const result: ParsedTripoProjects = { projectIds: [], invalid: [], duplicateCount: 0 }
  const seen = new Set<string>()
  for (const input of splitInputs(text)) {
    const parsed = extractProjectId(input)
    if ('reason' in parsed) { result.invalid.push({ input, reason: parsed.reason }); continue }
    const id = uuidPattern.test(parsed.projectId) ? parsed.projectId.toLowerCase() : parsed.projectId
    if (seen.has(id)) { result.duplicateCount += 1; continue }
    seen.add(id)
    result.projectIds.push(id)
  }
  return result
}
