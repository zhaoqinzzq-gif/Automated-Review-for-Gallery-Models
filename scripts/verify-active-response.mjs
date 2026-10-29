import assert from 'node:assert/strict'
import { extractActiveDecision } from './active-response.mjs'
const decision = { action: { kind: 'inspect' }, findings: [] }
const message = (phase, value) => ({ type: 'message', phase, content: [{ type: 'output_text', text: JSON.stringify(value) }] })
assert.deepEqual(extractActiveDecision({ output: [message('commentary', decision), message('final_answer', decision)] }), decision)
assert.deepEqual(extractActiveDecision({ output: [message(undefined, decision), message(undefined, decision)] }), decision)
assert.deepEqual(extractActiveDecision({ output_text: JSON.stringify(decision) }), decision)
assert.throws(() => extractActiveDecision({ output: [message(undefined, decision), message(undefined, { ...decision, findings: [1] })] }))
assert.throws(() => extractActiveDecision({ output: [] }))
assert.throws(() => extractActiveDecision({ output_text: '{}{}' }))
console.log('PASS phased output selection; identical duplicate handling; ambiguous/malformed output rejected')
