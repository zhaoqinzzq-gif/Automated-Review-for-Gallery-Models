import assert from 'node:assert/strict'
import { validateHypotheses, hypothesisFeaturePlans, validateHypothesisResults } from '../src/reviewHypotheses.ts'
import { validateLocalFindings, keepUnfinishedReviewSafe } from '../src/localInspection.ts'
const bounds = { x: .1, y: .2, width: .3, height: .3 }
const observation = { id: 'target-color-1', bounds }
const target = { id: 'target', screenshot: { status: 'ready', baseColor: 'color', geometry: 'geometry' }, independentObservations: [{ observations: [observation] }] }
const hypothesis = { observationIds: [observation.id], question: 'Two visible contours?', visibleSignal: 'A separate raised edge below a painted edge', alternative: 'Deliberate painted trim', test: 'registration', supportsDefect: 'Separate contours persist on the same surface', supportsAlternative: 'Raised edge is a distinct intentional trim', bounds }
assert.deepEqual(validateHypotheses([], target), [])
assert.deepEqual(hypothesisFeaturePlans([], target.id), [])
const hypotheses = validateHypotheses([hypothesis], target)
assert.equal(hypothesisFeaturePlans(hypotheses, target.id)[0].diagnosticTest, 'registration')
assert.throws(() => validateHypotheses([{ ...hypothesis, supportsAlternative: '' }], target), /双向/)
assert.throws(() => validateHypotheses([{ ...hypothesis, observationIds: ['missing'] }], target), /有效/)
assert.throws(() => validateHypotheses([{ ...hypothesis, test: 'normal_isolation' }], target), /成对/)
assert.throws(() => validateHypotheses([{ ...hypothesis, bounds: { ...bounds, x: .7, width: .1 } }], target), /不相交/)
const result = { hypothesisId: hypotheses[0].id, result: 'dismissed', evidenceSet: 'original', evidence: 'It is a separate trim', alternativeCheck: 'Visible geometry establishes separate part', issueIndex: -1 }
const finalTarget = { ...target, initialFinding: { hypotheses } }
assert.equal(validateHypothesisResults([result], finalTarget, [{ observationId: observation.id, result: 'explained', issueIndex: -1, evidenceSet: 'original' }])[0].result, 'dismissed')
assert.throws(() => validateHypothesisResults([], finalTarget, []), /遗漏/)
assert.throws(() => validateHypothesisResults([{ ...result, evidenceSet: 'adjusted' }], finalTarget, []), /机位/)
assert.throws(() => validateHypothesisResults([result], finalTarget, [{ observationId: observation.id, result: 'unresolved' }]), /不能宣称排除/)
assert.throws(() => validateHypothesisResults([{ ...result, result: 'confirmed', issueIndex: 0 }], finalTarget, []), /不一致/)
const finding = { id: target.id, result: 'not_confirmed', issueIndex: -1, textureObservation: 'Natural paint', geometryObservation: 'Separate trim', correspondenceObservation: 'No discrepancy', rationale: 'No signal', visibility: 'sufficient', hypotheses: [], featurePlans: [] }
assert.deepEqual(validateLocalFindings([finding], [target], [])[0].featurePlans, [])
assert.throws(() => validateLocalFindings([{ ...finding, cameraAdjustment: [{ yaw: 10, pitch: 0, focusX: .5, focusY: .5, zoom: 1, reason: 'Search' }] }], [target], []), /具体/)
const evaluation = { eligibilityDecision: 'PASS', score: .9, retentionProbability: .9 }
assert.equal(keepUnfinishedReviewSafe(evaluation, { status: 'completed', targets: [{ finding: { hypothesisResults: [{ result: 'unresolved' }] } }] }).eligibilityDecision, 'REVIEW')
console.log('PASS no forced hypothesis/crop; observable anchors; two-way predictions; available interventions; failed-view guard; no false dismissal or unrelated corroboration.')
