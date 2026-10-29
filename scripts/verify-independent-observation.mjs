import assert from 'node:assert/strict'
import { buildObservationContent, validateChannelObservation, validateObservationResolutions, observationsToResolve, observationFeaturePlans } from '../src/independentObservation.ts'
import { observeIndependentChannels } from '../src/observationClient.ts'
import { validateLocalFindings, keepUnfinishedReviewSafe } from '../src/localInspection.ts'
import { visibleDefectEvidence } from '../src/defectEvidence.ts'

const image = (letter) => 'data:image/jpeg;base64,' + letter.repeat(2400)
const screenshot = { status: 'ready', detail: image('D'), baseColor: image('B'), geometry: image('G'), normalOnly: image('N'), withoutNormal: image('W') }
const target = { id: 'inspection-1', kind: 'other', region: 'do not inherit this claimed defect', applicability: 'visible', locations: [], screenshot }
const left = { x: .1, y: .3, width: .2, height: .2 }
const right = { x: .65, y: .3, width: .2, height: .2 }
const observation = (name, side, channel, box, appearance = 'coherent') => ({
  name, side, channel, bounds: box ? [box] : [], visibility: box ? 'visible' : 'unobservable', appearance,
  description: appearance === 'incoherent' ? 'Visible fragmented patch with unclear rim' : 'Continuous visible rim',
})
const colorRaw = { targets: [{ targetId: target.id, coverage: 'complete', coverageNote: 'Both repeated parts described', observations: [
  observation('left lamp', 'screen_left', 'baseColor', left),
  observation('right lamp fragments', 'screen_right', 'baseColor', right, 'incoherent'),
] }] }
const reliefRaw = { targets: [{ targetId: target.id, coverage: 'complete', coverageNote: 'Both rims described independently', observations: [
  observation('left rim', 'screen_left', 'geometry', left),
  observation('right rim', 'screen_right', 'normalOnly', right),
] }] }
const color = validateChannelObservation(colorRaw, 'color', [target])[0]
const relief = validateChannelObservation(reliefRaw, 'relief', [target])[0]
const independent = [color, relief]
const dataOnly = { ...target, independentObservations: independent }

const colorInput = buildObservationContent('color', [target])
const reliefInput = buildObservationContent('relief', [target])
assert.deepEqual(colorInput.filter((item) => item.type === 'input_image').map((item) => item.image_url), [screenshot.baseColor])
assert.deepEqual(reliefInput.filter((item) => item.type === 'input_image').map((item) => item.image_url), [screenshot.geometry, screenshot.normalOnly])
assert.ok(!JSON.stringify(colorInput).includes(target.region))
assert.ok(!JSON.stringify(reliefInput).includes(target.region))
assert.throws(() => validateChannelObservation(reliefRaw, 'color', [target]), /通道/)
assert.throws(() => validateChannelObservation(reliefRaw, 'relief', [{ ...target, screenshot: { ...screenshot, normalOnly: undefined } }]), /通道/)
assert.throws(() => validateChannelObservation({ targets: [] }, 'color', [target]), /覆盖/)
assert.throws(() => validateChannelObservation({ targets: [{ ...colorRaw.targets[0], observations: [{ ...colorRaw.targets[0].observations[0], bounds: [{ ...left, x: .99 }] }] }] }, 'color', [target]), /坐标/)

const plans = observationFeaturePlans(independent, target.id)
assert.equal(plans.length, 2)
assert.ok(plans[0].observationIds.includes(color.observations[1].id))
assert.ok(!plans[0].observationIds.includes(color.observations[0].id))
for (const key of ['x', 'y', 'width', 'height']) {
  assert.ok(Math.abs(plans[0].bounds[key] - right[key]) < 1e-9)
  assert.ok(Math.abs(plans[1].bounds[key] - left[key]) < 1e-9)
}
assert.equal(new Set(plans.flatMap((plan) => plan.observationIds)).size, 4)
assert.equal(observationFeaturePlans([{ ...color, observations: [{ ...color.observations[0], bounds: undefined }] }], target.id).length, 0)

const resolves = independent.flatMap((record) => record.observations).map((item) => ({
  observationId: item.id, result: 'explained', explanation: 'Specific visible contour is deliberate paint on this part',
  alternativeExplanation: 'A flat marking does not require sculpted relief', evidenceSet: 'original', comparison: 'baseColor',
  issueIndex: -1, summary: '', defectBounds: [], explanationEvidence: [{ basis: 'visible_design', observation: 'The same localized contour is continuous and intentionally bounded in the supplied color channel.', bounds: item.bounds }],
}))
assert.equal(validateObservationResolutions(resolves, dataOnly, []).length, 4)
assert.throws(() => validateObservationResolutions(resolves.slice(1), dataOnly, []), /遗漏/)
assert.throws(() => validateObservationResolutions([resolves[0], resolves[0], ...resolves.slice(2)], dataOnly, []), /重复/)
assert.throws(() => validateObservationResolutions(resolves.map((item) => ({ ...item, evidenceSet: 'adjusted' })), dataOnly, []), /不存在/)
assert.throws(() => validateObservationResolutions(resolves.map((item) => ({ ...item, alternativeExplanation: '' })), dataOnly, []), /解释/)

const issues = [{ category: 'texture_projection_damage', region: 'right lamp', designIntentAmbiguity: .1, rationale: 'Visible fragment', evidenceViews: ['detail'] }]
const confirmedRight = { ...resolves[1], result: 'confirmed', issueIndex: 0, summary: '右侧灯具可见色块破碎。', defectBounds: [right] }
const confirmed = resolves.map((item) => item.observationId === confirmedRight.observationId ? confirmedRight : item)
assert.equal(validateObservationResolutions(confirmed, dataOnly, issues)[1].result, 'confirmed')
assert.throws(() => validateObservationResolutions(confirmed.map((item) => item.result === 'confirmed' ? { ...item, defectBounds: [left] } : item), dataOnly, issues), /其他部位/)
assert.throws(() => validateObservationResolutions(confirmed.map((item) => item.result === 'confirmed' ? { ...item, defectBounds: [] } : item), dataOnly, issues), /具体缺陷/)

const partial = [{ ...color, coverage: 'partial', coverageNote: 'One hidden connection needs assessment' }, relief]
const pendingCoverage = { ...resolves[0], observationId: target.id + '-color-coverage', result: 'unresolved', explanation: 'Connection cannot be assessed from supplied views' }
assert.equal(observationsToResolve(partial).length, 5)
assert.throws(() => validateObservationResolutions(resolves, { ...dataOnly, independentObservations: partial }, []), /遗漏/)
assert.equal(validateObservationResolutions([...resolves, pendingCoverage], { ...dataOnly, independentObservations: partial }, []).at(-1).result, 'unresolved')
assert.throws(() => validateObservationResolutions([...resolves, { ...pendingCoverage, result: 'confirmed', issueIndex: 0, defectBounds: [right], summary: 'gap' }], { ...dataOnly, independentObservations: partial }, issues), /覆盖不足/)

const finding = { id: target.id, result: 'not_confirmed', textureObservation: 'Independent color inventory', geometryObservation: 'Independent relief inventory', correspondenceObservation: 'Actual parts compared', rationale: 'Local verification', issueIndex: -1, visibility: 'sufficient', featurePlans: [], evidenceSet: 'original', comparison: 'geometry' }
const first = validateLocalFindings([finding], [dataOnly], [])[0]
assert.deepEqual(first.featurePlans, plans)
const features = plans.map((plan) => ({ ...plan, screenshot }))
const checks = features.map((feature) => ({ featureId: feature.id, colorTrace: [], reliefTrace: [], relation: 'painted_detail', reliefChannel: 'geometry', result: 'not_confirmed', issueIndex: -1, observation: 'Visible intended painted feature', alternativeExplanation: 'Flat design supported by images', summary: '', defectBounds: [] }))
const finalTarget = { ...dataOnly, features, featureReviewComplete: true }
const finalFinding = { ...finding, boundaryChecks: checks, observationResolutions: resolves }
assert.equal(validateLocalFindings([finalFinding], [finalTarget], [])[0].result, 'not_confirmed')
assert.throws(() => validateLocalFindings([{ ...finalFinding, result: 'confirmed', issueIndex: 0 }], [finalTarget], issues), /没有对应/)
assert.throws(() => validateLocalFindings([{ ...finalFinding, observationResolutions: confirmed }], [finalTarget], issues), /矛盾/)
const finalConfirmed = validateLocalFindings([{ ...finalFinding, result: 'confirmed', issueIndex: 0, observationResolutions: confirmed }], [finalTarget], issues)[0]
const borrowedProof = checks.map((check, index) => index === 1 ? { ...check, result: 'confirmed', issueIndex: 0, summary: 'Wrong member' } : check)
assert.throws(() => validateLocalFindings([{ ...finalFinding, result: 'confirmed', issueIndex: 0, observationResolutions: confirmed, boundaryChecks: borrowedProof }], [finalTarget], issues), /该部位/)
const evaluation = { eligibilityDecision: 'PASS', score: .9, retentionProbability: .9, issues }
const review = { status: 'completed', targets: [{ ...finalTarget, finding: { ...finalFinding, observationResolutions: validateObservationResolutions(resolves, dataOnly, []) } }] }
assert.equal(keepUnfinishedReviewSafe(evaluation, review).eligibilityDecision, 'PASS')
const pending = { ...review, targets: [{ ...review.targets[0], finding: { ...finalFinding, observationResolutions: [] } }] }
assert.equal(keepUnfinishedReviewSafe(evaluation, pending).eligibilityDecision, 'REVIEW')
assert.equal(keepUnfinishedReviewSafe(evaluation, { ...review, targets: [{ ...finalTarget, finding: { ...finalFinding, observationResolutions: resolves.map((item) => ({ ...item, result: 'unresolved' })) } }] }).eligibilityDecision, 'REVIEW')
assert.equal(keepUnfinishedReviewSafe({ ...evaluation, eligibilityDecision: 'REJECT' }, pending).eligibilityDecision, 'REJECT')
assert.equal(visibleDefectEvidence({ ...evaluation, localReview: { ...review, targets: [{ ...finalTarget, finding: finalConfirmed }] } })[0].summary, confirmedRight.summary)

const requests = []
const mock = async (_url, options) => {
  const body = JSON.parse(options.body)
  requests.push(body)
  assert.equal(body.stage, 'independent_observation')
  assert.equal(body.firstPass, undefined)
  assert.equal(body.evidenceImages, undefined)
  assert.equal(body.calibrationCases, undefined)
  assert.deepEqual(Object.keys(body.localEvidence[0].screenshot).sort(), body.observationMode === 'color' ? ['baseColor', 'status'] : ['geometry', 'normalOnly', 'status'])
  return new Response(JSON.stringify({ ok: true, observations: [body.observationMode === 'color' ? color : relief] }), { status: 200 })
}
const observed = await observeIndependentChannels([target], 'mock-model', mock)
assert.equal(requests.length, 2)
assert.equal(observed.observations.length, 2)
assert.equal(observed.errors.length, 0)
const partialFailure = await observeIndependentChannels([target], 'mock-model', async (url, options) => {
  if (JSON.parse(options.body).observationMode === 'relief') throw new Error('simulated service failure')
  return mock(url, options)
})
assert.equal(partialFailure.observations.length, 1)
assert.equal(partialFailure.errors.length, 1)
console.log('PASS independent channel isolation; repeated-part coverage; unreadable candidate retention; wrong-part evidence rejection; missing/contradictory resolutions; flat-design control; bounded parallel requests and partial failure preservation. No live AI calls.')
