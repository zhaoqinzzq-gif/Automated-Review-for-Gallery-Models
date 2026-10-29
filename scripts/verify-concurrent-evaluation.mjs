import test from 'node:test'
import assert from 'node:assert/strict'
import { runConcurrentEvaluations } from '../src/concurrentEvaluation.ts'

const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('all 13 jobs launch before any job completes, including jobs beyond the visible page', async () => {
  const items = Array.from({ length: 13 }, (_, i) => ({ id: i }))
  const jobs = items.map(deferred)
  const started = []; const progress = []
  const batch = runConcurrentEvaluations(items, ({ id }) => { started.push(id); return jobs[id].promise }, value => progress.push(value))
  assert.deepEqual(started, items.map(x => x.id))
  assert.equal(progress.length, 0)
  let complete = false
  batch.then(() => { complete = true })
  jobs[12].resolve(true)
  await flush()
  assert.deepEqual(progress[0], { total: 13, completed: 1, failed: 0 })
  assert.equal(complete, false)
  for (const id of [2, 8, 0, 6, 11, 3, 7, 10, 5, 1, 9, 4]) jobs[id].resolve(true)
  assert.deepEqual(await batch, { total: 13, completed: 13, failed: 0 })
  assert.deepEqual(progress.map(p => p.completed), Array.from({ length: 13 }, (_, i) => i + 1))
  assert.equal(progress[0].completed, 1, 'progress snapshots are not mutated later')
})

test('sync throw, rejected promise and unsuccessful result do not prevent other jobs from finishing', async () => {
  const last = deferred(); const started = []; const progress = []
  const batch = runConcurrentEvaluations([0, 1, 2, 3, 4], id => {
    started.push(id)
    if (id === 0) throw new Error('synthetic preparation failure')
    if (id === 1) return Promise.reject(new Error('synthetic API failure'))
    if (id === 2) return false
    if (id === 3) return true
    return last.promise
  }, p => progress.push(p))
  assert.deepEqual(started, [0, 1, 2, 3, 4])
  await flush()
  assert.deepEqual(progress.at(-1), { total: 5, completed: 4, failed: 3 })
  last.resolve(true)
  assert.deepEqual(await batch, { total: 5, completed: 5, failed: 3 })
})

test('a task remains pending until its save operation finishes', async () => {
  const save = deferred(); const progress = []
  const batch = runConcurrentEvaluations([0, 1], async id => {
    if (id === 0) await save.promise
    return true
  }, p => progress.push(p))
  await flush()
  assert.deepEqual(progress, [{ total: 2, completed: 1, failed: 0 }])
  save.resolve()
  assert.deepEqual(await batch, { total: 2, completed: 2, failed: 0 })
})

test('uses an immutable batch snapshot and handles an empty batch without starting work', async () => {
  const ids = [1, 2, 3]; const job = deferred(); const seen = []
  const batch = runConcurrentEvaluations(ids, id => { seen.push(id); return job.promise }, () => {})
  ids.push(4)
  assert.deepEqual(seen, [1, 2, 3]); job.resolve(true)
  assert.deepEqual(await batch, { total: 3, completed: 3, failed: 0 })
  assert.deepEqual(await runConcurrentEvaluations([], () => { throw new Error('must not run') }, () => { throw new Error('must not report') }), { total: 0, completed: 0, failed: 0 })
})
