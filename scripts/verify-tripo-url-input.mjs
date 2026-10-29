import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { parseTripoProjectInputs } from '../src/tripoProjectInput.ts'
const { projectIds, urls } = JSON.parse(await fs.readFile(new URL('./fixtures/tripo-url-examples.json', import.meta.url), 'utf8'))
const id = projectIds[0]
const url = urls[0]

test('all 16 supplied Tripo sharing URLs extract exactly the path IDs in order', () => {
  for (const separator of ['\n', ' ', '\t', '\r\n', '\u00a0']) {
    const result = parseTripoProjectInputs(urls.join(separator))
    assert.deepEqual(result, { projectIds, invalid: [], duplicateCount: 0 })
  }
})
test('accepts the user message Markdown link format without double-counting URL labels', () => {
  const text = urls.map(link => `[${link}](${link})`).join(' ')
  assert.deepEqual(parseTripoProjectInputs(text), { projectIds, invalid: [], duplicateCount: 0 })
  assert.deepEqual(parseTripoProjectInputs(`[模型名称](${url} "标题")`), { projectIds: [id], invalid: [], duplicateCount: 0 })
})
test('IDs and URLs can be mixed, deduplicated and normalized for UUID letter case', () => {
  const input = `${id}, ${url}\n${id.toUpperCase()}\n${urls[1]}\n${projectIds[1]}`
  assert.deepEqual(parseTripoProjectInputs(input), { projectIds: projectIds.slice(0, 2), invalid: [], duplicateCount: 3 })
})
test('only the path is used: query values, invite codes, UUIDs in fragments are never extra IDs', () => {
  const input = `https://studio.tripo3d.ai/3d-model/${id}?invite_code=${projectIds[1]},extra;more&redirect=https://elsewhere.invalid/${projectIds[2]}#${projectIds[3]}`
  assert.deepEqual(parseTripoProjectInputs(input), { projectIds: [id], invalid: [], duplicateCount: 0 })
  const invalid = parseTripoProjectInputs(`https://studio.tripo3d.ai/?projectId=${id}`)
  assert.deepEqual(invalid.projectIds, []); assert.equal(invalid.invalid.length, 1)
})
test('accepts URL without query, trailing slash, fragment, copied brackets/globe and invisible spaces', () => {
  const versions = [`https://studio.tripo3d.ai/3d-model/${id}`, `https://studio.tripo3d.ai/3d-model/${id}/?invite_code=abc#view`, `<${url}>`, `（${url}）`, `🌐${url}🌐`, url.replace('/3d-model/', '/3d-model/\u200b'), `studio.tripo3d.ai/3d-model/${id}`]
  for (const value of versions) assert.deepEqual(parseTripoProjectInputs(value), { projectIds: [id], invalid: [], duplicateCount: 0 }, value)
})
test('legacy standalone IDs still accept original character set and delimiters', () => {
  assert.deepEqual(parseTripoProjectInputs('project_A,project-B;projectC，projectD；projectE、projectF'), { projectIds: ['project_A','project-B','projectC','projectD','projectE','projectF'], invalid: [], duplicateCount: 0 })
  assert.deepEqual(parseTripoProjectInputs('「」').projectIds, [])
  assert.equal(parseTripoProjectInputs('a'.repeat(201)).invalid.length, 1)
})
test('rejects foreign hosts, embedded credentials, wrong protocol or wrong model path', () => {
  const invalid = [
    `https://foreign.invalid/3d-model/${id}`, `https://studio.tripo3d.ai.foreign.invalid/3d-model/${id}`,
    `https://studio.tripo3d.ai@foreign.invalid/3d-model/${id}`, `https://user:password@studio.tripo3d.ai/3d-model/${id}`,
    `ftp://studio.tripo3d.ai/3d-model/${id}`, `javascript:alert(1)`,
    `https://studio.tripo3d.ai:8443/3d-model/${id}`, `https://studio.tripo3d.ai/models/${id}`, `https://studio.tripo3d.ai/3d-model/${id}/other`,
    'https://studio.tripo3d.ai/3d-model/', 'https://studio.tripo3d.ai/3d-model/%2fetc', 'https://studio.tripo3d.ai/3d-model/%E0%A4%A',
  ]
  for (const value of invalid) {
    const result = parseTripoProjectInputs(value)
    assert.deepEqual(result.projectIds, [], value); assert.equal(result.invalid.length, 1, value)
    assert(result.invalid[0].reason.length > 0)
  }
})
test('reports invalid items alongside valid items without guessing IDs from arbitrary text', () => {
  const result = parseTripoProjectInputs(`${url}\n不是模型ID\nhttps://example.com/3d-model/${projectIds[1]}`)
  assert.deepEqual(result.projectIds, [id]); assert.equal(result.invalid.length, 2)
  assert.equal(result.invalid[0].input, '不是模型ID')
})
test('empty and punctuation-only input returns no import IDs', () => {
  for (const input of ['', ' \t\n\u00a0', ',;，；、', '🌐']) assert.deepEqual(parseTripoProjectInputs(input), { projectIds: [], invalid: [], duplicateCount: 0 })
})
test('valid encoded ID is decoded once; slashes, question marks and shell metacharacters are rejected', () => {
  const input = `https://studio.tripo3d.ai/3d-model/%32${id.slice(1)}?x=1`
  assert.deepEqual(parseTripoProjectInputs(input).projectIds, [id])
  for (const suffix of ['%2Fescape', '%3Fx=1', '%252fescape', '%24command']) {
    assert.equal(parseTripoProjectInputs(`https://studio.tripo3d.ai/3d-model/${id}${suffix}`).invalid.length, 1)
  }
})


test('accepts workspace, title-prefixed, http and table-copy model links, never importing titles or table separators', () => {
  const a = `http://studio.tripo3d.ai/3d-model/cannon-on-wooden-carriage-${id}`
  const b = `https://studio.tripo3d.ai/workspace/generate/elf-archer-${projectIds[1]}?invite_code=x`
  const table = `| [cannon](${a}) | |\n| --- | :---: |\n| [elf](${b}) | |\n| | |\n| ${urls[2]}<br> | |`
  assert.deepEqual(parseTripoProjectInputs(table), { projectIds: projectIds.slice(0, 3), invalid: [], duplicateCount: 0 })
  assert.equal(parseTripoProjectInputs('https://studio.tripo3d.ai/?category=featured').invalid.length, 1)
  for (const suffix of ['title-without-uuid', `title-${id}-extra`, `bad%2Ftitle-${id}`]) {
    assert.equal(parseTripoProjectInputs(`https://studio.tripo3d.ai/3d-model/${suffix}`).invalid.length, 1)
  }
})
