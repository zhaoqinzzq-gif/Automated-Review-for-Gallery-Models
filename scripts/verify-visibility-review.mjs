import assert from 'node:assert/strict'
import { validateVisibility } from '../src/visibilityReview.ts'
import { acquireInspectionVisibility } from '../src/visibilityClient.ts'
import { keepUnfinishedReviewSafe } from '../src/localInspection.ts'
const adjustment = { yaw: 12, pitch: -10, focusX: .5, focusY: .5, zoom: .8, reason: '露出被挡区域' }
const coverage = [{ slot: 'other', part: '目标表面边界', state: 'visible', evidence: '边界在当前机位可读' }]
const initial = { frameId: 'target-view-0', goal: '检查目标表面边界', targetMatch: 'yes', visibility: 'partial', visible: '边缘', missing: '内侧', obstruction: '前方附件', outcome: 'initial', outcomeReason: '内侧被遮挡', action: 'move', expectedReveal: '内侧边界', coverage, coverageComplete: true, adjustment: [adjustment] }
assert.equal(validateVisibility(initial, initial.frameId, '', false).action, 'move')
assert.throws(() => validateVisibility({ ...initial, goal: '换目标' }, initial.frameId, initial.goal, false), /替换/)
assert.throws(() => validateVisibility({ ...initial, visibility: 'sufficient' }, initial.frameId, '', false), /不能标记/)
assert.throws(() => validateVisibility({ ...initial, action: 'finish', adjustment: [] }, initial.frameId, '', false), /不能完成/)
assert.throws(() => validateVisibility({ ...initial, expectedReveal: '' }, initial.frameId, '', false), /预期/)
const target = { id: 'target', region: '实际部位', applicability: 'visible', locations: [], screenshot: { status: 'ready', camera: {}, detail: 'original' } }
const finish = { ...initial, frameId: 'target-view-1', visibility: 'sufficient', missing: '', obstruction: '', outcome: 'improved', outcomeReason: '内侧已露出', action: 'finish', adjustment: [], expectedReveal: '' }
let calls = 0
const request = async (_url, options) => {
  const input = JSON.parse(options.body).visibilityInput
  if (calls === 1) { assert.equal(input.goal, initial.goal); assert.equal(input.previous.detail, 'original'); assert.equal(input.current.detail, 'moved') }
  return { ok: true, json: async () => ({ ok: true, visibility: calls++ === 0 ? initial : finish }) }
}
const result = await acquireInspectionVisibility([target], {}, async () => ({ status: 'ready', camera: {}, detail: 'moved' }), request)
assert.equal(result[0].screenshot.detail, 'moved')
assert.equal(result[0].visibilityReview.status, 'sufficient')
assert.equal(result[0].visibilityReview.steps.length, 2)
const faceInitial = { ...initial, frameId: 'face-view-0', goal: '检查面部', coverage: [
  { slot: 'eye_1', part: '可见眼部', state: 'visible', evidence: '眼睑和眼球可读' },
  { slot: 'eye_2', part: '另一侧眼部', state: 'occluded', evidence: '被刘海遮挡' },
  { slot: 'nose', part: '鼻部', state: 'visible', evidence: '鼻梁可读' },
  { slot: 'mouth', part: '口部', state: 'visible', evidence: '嘴唇可读' },
  { slot: 'cheeks_jaw', part: '面颊下颌', state: 'visible', evidence: '轮廓可读' },
], coverageComplete: false }
assert.throws(() => validateVisibility({ ...faceInitial, visibility: 'sufficient', missing: '' }, faceInitial.frameId, faceInitial.goal, false, 'face'), /不能标记/)
let moves = 0
const exhausted = await acquireInspectionVisibility([target], {}, async () => { moves++; return { status: 'ready', camera: {}, detail: 'partial' } }, async (_url, options) => {
  const input = JSON.parse(options.body).visibilityInput
  return { ok: true, json: async () => ({ ok: true, visibility: { ...initial, frameId: input.frameId, outcome: input.steps.length ? 'unchanged' : 'initial' } }) }
})
assert.equal(moves, 3)
assert.equal(exhausted[0].visibilityReview.steps.length, 4)
assert.equal(exhausted[0].visibilityReview.status, 'partial')
assert.equal(exhausted[0].screenshot.detail, 'original')
assert.equal(keepUnfinishedReviewSafe({ eligibilityDecision: 'PASS', score: .9, retentionProbability: .9 }, { status: 'completed', targets: exhausted }).eligibilityDecision, 'REVIEW')
const failed = await acquireInspectionVisibility([target], {}, async () => { throw new Error('miss') }, async (_url, options) => {
  const input = JSON.parse(options.body).visibilityInput
  return { ok: true, json: async () => ({ ok: true, visibility: { ...initial, frameId: input.frameId, outcome: input.steps.length ? 'improved' : 'initial' } }) }
})
assert.equal(failed[0].visibilityReview.status, 'error')
assert.equal(failed[0].visibilityReview.steps[0].executionError, 'miss')
const noLocation = await acquireInspectionVisibility([{ ...target, screenshot: undefined }], {}, async () => { throw new Error('must not move') }, async () => { throw new Error('must not request') })
assert.equal(noLocation[0].visibilityReview.status, 'unobservable')
let totalMoves = 0
const many = await acquireInspectionVisibility(Array.from({ length: 4 }, (_, index) => ({ ...target, id: `target-${index}` })), {}, async () => { totalMoves++; return { status: 'ready', camera: {}, detail: 'partial' } }, async (_url, options) => {
  const input = JSON.parse(options.body).visibilityInput
  return { ok: true, json: async () => ({ ok: true, visibility: { ...initial, frameId: input.frameId, outcome: input.steps.length ? 'unchanged' : 'initial' } }) }
})
assert.equal(totalMoves, 8)
assert.equal(many.length, 4)
assert.ok(many.every((entry) => entry.visibilityReview.steps.length > 0 && entry.visibilityReview.status === 'partial'))
console.log('PASS goal identity, action feedback, bounded moves, best-frame preservation, failed motion, missing localization and incomplete-review gating')
