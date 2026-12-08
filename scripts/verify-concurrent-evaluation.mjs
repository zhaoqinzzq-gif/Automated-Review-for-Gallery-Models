import test from 'node:test'
import assert from 'node:assert/strict'
import { runConcurrentEvaluations } from '../src/concurrentEvaluation.ts'
import { EvaluationSlots, evaluationParallelism } from '../src/evaluationSlots.ts'

const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('one submission runs twelve models and replenishes without truncating all 13', async () => {
  assert.equal(evaluationParallelism, 12, 'user-selected execution limit')
  const jobs = Array.from({ length: 13 }, deferred), started = [], progress = []
  let active = 0, peak = 0
  const batch = runConcurrentEvaluations(jobs, async job => {
    started.push(jobs.indexOf(job)); active++; peak = Math.max(peak, active)
    try { return await job.promise } finally { active-- }
  }, p => progress.push(p))
  assert.deepEqual(started, Array.from({ length: 12 }, (_, i) => i))
  jobs[1].resolve(true); await flush()
  assert.deepEqual(started, Array.from({ length: 13 }, (_, i) => i))
  assert.equal(progress[0].completed, 1)
  for (const job of jobs) job.resolve(true)
  assert.deepEqual(await batch, { total: 13, completed: 13, failed: 0 })
  assert.equal(peak, 12); assert.equal(new Set(started).size, 13)
  assert.deepEqual(progress.map(p => p.completed), Array.from({ length: 13 }, (_, i) => i + 1))
  assert.equal(progress[0].completed, 1, 'previous progress values must not mutate')
})

test('the thirteenth task waits until a previous result is saved', async () => {
  const saves = Array.from({ length: 13 }, deferred), started = []
  const batch = runConcurrentEvaluations(saves, async save => {
    started.push(saves.indexOf(save)); await save.promise; return true
  }, () => {})
  await flush(); assert.equal(started.length, 12)
  saves[0].resolve(); await flush(); assert.equal(started.length, 13)
  saves.forEach(save => save.resolve())
  assert.deepEqual(await batch, { total: 13, completed: 13, failed: 0 })
})

test('sync failures, rejections and false returns do not lose queued models', async () => {
  const started = []
  const result = await runConcurrentEvaluations(Array.from({ length: 13 }, (_, i) => i), id => {
    started.push(id)
    if (id === 0) throw Error('preparation failure')
    if (id === 1) return Promise.reject(Error('API failure'))
    return id !== 2
  }, () => {})
  assert.equal(started.length, 13)
  assert.deepEqual(result, { total: 13, completed: 13, failed: 3 })
})

test('batch snapshot excludes later additions; an empty batch starts nothing', async () => {
  const items = Array.from({ length: 10 }, (_, i) => i), wait = deferred(), seen = []
  const batch = runConcurrentEvaluations(items, async id => { seen.push(id); await wait.promise; return true }, () => {})
  items.push(10); wait.resolve(); await batch
  assert.deepEqual(seen, Array.from({ length: 10 }, (_, i) => i))
  assert.deepEqual(await runConcurrentEvaluations([], () => { throw Error('must not run') }, () => { throw Error('must not report') }), { total: 0, completed: 0, failed: 0 })
})

test('default worker pool also caps manual tasks at twelve and guards double release', async () => {
  const slots = new EvaluationSlots()
  assert.equal(slots.capacity, 12)
  const leases = await Promise.all(Array.from({ length: 12 }, () => slots.acquire()))
  assert.equal(new Set(leases.map(lease => lease.id)).size, 12)
  let next
  const queued = slots.acquire().then(lease => { next = lease })
  await flush(); assert.equal(next, undefined)
  leases[2].release(); leases[2].release(); await queued; assert.equal(next.id, 3)
  let extra
  const more = slots.acquire().then(lease => { extra = lease })
  await flush(); assert.equal(extra, undefined)
  next.release(); await more; assert.equal(extra.id, 3)
  leases.forEach(lease => lease.release()); extra.release()
})

