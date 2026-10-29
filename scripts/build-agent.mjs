import { build } from 'rolldown'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
const output = path.resolve(process.argv[2] || 'outputs/local-agent/server.mjs')
await mkdir(path.dirname(output), { recursive: true })
await build({ input: 'local-agent/server.mjs', platform: 'node', output: { file: output, format: 'esm', codeSplitting: false } })
console.log(`Standalone agent: ${output}`)
