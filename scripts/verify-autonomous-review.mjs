import assert from 'node:assert/strict'
import { responseText } from '../responseText.ts'
import { applyAutonomousScores, readAutonomousScores } from '../src/autonomousScoring.ts'
import { readOpenObservation, readOpenReview, toGalleryEvaluation } from '../src/autonomousReview.ts'
const message = (phase, text) => ({ type: 'message', phase, content: [{ type: 'output_text', text }] })
assert.equal(responseText({ output: [message('commentary', 'Thinking'), message('final_answer', '{"ok":true}')] }), '{"ok":true}')
assert.throws(() => responseText({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output_text: '{}' }), /未完成/)
assert.throws(() => responseText({ output: [message(undefined, '{}'), message(undefined, '{"ok":true}')] }), /多个/)
const screenshot = { status: 'ready', detail: 'image', geometry: 'image', baseColor: 'image', note: 'test' }
const frames = [{ id: 'frame-1', targetId: 'inspection-1', screenshot }]
const traces = [{ targetId: 'inspection-1', region: 'assembly', status: 'completed', steps: [{ frameId: 'frame-1', analysis: 'Independent conclusion' }] }]
const targets = [{ id: 'inspection-1', kind: 'other', applicability: 'visible', region: 'assembly', rationale: 'important', locations: [], screenshot, visibilityReview: { status: 'sufficient' } }]
const observation = { analysis: 'No specific damage found', nextView: [] }
assert.equal(readOpenObservation(observation, frames, 2).analysis, observation.analysis)
const move = { sourceFrame: 'frame-1', yaw: 15, pitch: 0, zoom: .8, focusX: .5, focusY: .5, reason: 'see hidden edge' }
assert.throws(() => readOpenObservation({ ...observation, nextView: [move] }, frames, 0), /预算/)
assert.throws(() => readOpenObservation({ ...observation, nextView: [{...move, sourceFrame:'wrong'}] }, frames, 2), /机位/)
const raw = { summary: 'No issues', designIntent: 'Simple clean surface', materialStyle: 'simplified', dimensions: { contour: .9, shape: .9, surface: .9, material: .9, multiview: .9 }, findings: [] }
const normal = toGalleryEvaluation(readOpenReview(raw, frames, traces), frames, traces, targets, true)
assert.equal(normal.eligibilityDecision, 'PASS')
assert.equal(normal.issues.length, 0)
const finding = { status: 'uncertain', targetId:'inspection-1', frameId:'frame-1', region:'assembly edge', summary:'The transition needs review', evidence:'Visible transition', category:'texture_misalignment', dimension:'material', impact:'moderate', comparison:'baseColor', bounds:[{x:.2,y:.2,width:.3,height:.3}] }
const uncertain = toGalleryEvaluation(readOpenReview({...raw,findings:[finding]},frames,traces),frames,traces,targets,true)
assert.equal(uncertain.eligibilityDecision, 'REVIEW')
assert.equal(uncertain.issues.length, 0)
assert.equal(uncertain.autonomousReview.concerns.length, 1)
const damaged = toGalleryEvaluation(readOpenReview({...raw,findings:[{...finding,status:'confirmed',impact:'major'}]},frames,traces),frames,traces,targets,true)
assert.equal(damaged.eligibilityDecision,'REJECT')
assert.equal(damaged.issues[0].region, finding.region)
assert.throws(()=>readOpenReview({...raw,findings:[{...finding,frameId:'other'}]},frames,traces),/机位/)
assert.throws(()=>readOpenReview({...raw,findings:[{...finding,bounds:[{x:.9,y:.2,width:.3,height:.3}]}]},frames,traces),/越界/)
assert.throws(()=>readOpenReview({...raw,findings:[{...finding,comparison:'normalOnly'}]},frames,traces),/通道/)
assert.equal(toGalleryEvaluation(raw,frames,[{...traces[0],status:'error'}],targets,true).eligibilityDecision,'REVIEW')
console.log('PASS: phase-aware response parsing, no invented findings, unconfirmed concerns kept separate, same-frame validation, bounded moves and error preservation')
const probabilities = readAutonomousScores({retentionProbability:.82,appealScore:.86,decisionConfidence:.91})
const scored = applyAutonomousScores(normal,probabilities)
assert.equal(scored.retentionProbability,.82)
assert.notEqual(scored.retentionProbability,scored.visualScore)
assert.equal(scored.appealScore,.86)
assert.equal(scored.decisionConfidence,.91)
assert.equal(applyAutonomousScores(uncertain,probabilities).eligibilityDecision,'REVIEW')
assert.equal(applyAutonomousScores(damaged,probabilities).eligibilityDecision,'REJECT')
assert.throws(()=>readAutonomousScores({retentionProbability:.8}),/缺少/)
console.log('PASS retention probability is independent of dimension average; human review and confirmed rejection gates preserved')

