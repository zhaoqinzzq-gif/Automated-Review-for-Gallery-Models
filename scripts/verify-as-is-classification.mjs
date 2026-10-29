import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import path from 'node:path'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const { classifyAsIs } = await import('../src/asIsClassification.ts')
const { applyPostScreening, postScreeningReason } = await import('../src/postScreening.ts')
const copy = structuredClone
function fixture({ category = 'texture_misalignment', impact = 'moderate', importance = 'critical', display = 'key_detail', disposition = 'defect', confidence = .97, status = 'confirmed', assessmentImpact = 'repair', triangleCount = 5000 } = {}) {
  return {
    retentionProbability: .91, appealScore: .9, decisionConfidence: .9, eligibilityDecision: 'REVIEW', hasTexture: true,
    autonomousReview: { status: 'completed', observations: [{targetId:'whole-model', status:'completed', steps:[{frameId:'global-front',analysis:'valid whole-asset observation'}]}] },
    policyDecision: {
      version:'2026-10-19-evidence-policy-v2',decision:'REVIEW',rawScores:{retentionProbability:.91,appealScore:.9,decisionConfidence:.9},technicalErrors:[],
      context:{asset:{triangleCount,meshCount:1,textureCount:1,profile:'low_poly'},geometry:{status:'ready',truncated:false,candidates:[]}},
      findings:[{findingId:'f1',status,targetId:'whole-model',frameId:'global-front',region:'test area',summary:'visible impairment',evidence:'observed damage in matched channels',category,impact,dimension:'material',comparison:'baseColor'}],
      assessment:{findingAssessments:[{findingId:'f1',groupId:'g1',disposition,importance,impact:assessmentImpact,display,confidence,reason:'old reasoning mentioned repair'}],coverageAssessments:[{targetId:'whole-model',state:'sufficient',observed:'whole asset',missing:'',reason:'required external evidence sufficient'}],candidateAssessments:[],materialAssessment:{designSupported:true,reason:'visible design'},cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}},
    },
  }
}
const decide = e => classifyAsIs(e).decision
const addFailure = e => {
  e.autonomousReview.status='partial'
  e.autonomousReview.observations.push({targetId:'other',status:'error',error:'fetch failed',steps:[]})
  e.policyDecision.technicalErrors.push({targetId:'other',message:'fetch failed'})
  e.policyDecision.assessment.coverageAssessments.push({targetId:'other',state:'technical_failure',observed:'none',missing:'other necessary region',reason:'network'})
  return e
}

test('critical confirmed moderate visible damage rejects without requiring total loss of recognizability',()=>{
  const e=fixture(); assert.equal(decide(e),'REJECT');assert.equal(applyPostScreening(e),'REJECT');assert.match(postScreeningReason(e,'REJECT'),/拒绝/)
  assert.equal(classifyAsIs(e).findings[0].confidence,.97)
})
test('partial + reject is valid; unrelated failure does not downgrade',()=>{
  const c=classifyAsIs(addFailure(fixture()));assert.equal(c.decision,'REJECT');assert.equal(c.runStatus,'partial');assert.equal(c.evidenceStatus,'incomplete');assert.deepEqual(c.supportingFindingIds,['f1'])
})
test('unseen/failed other region does not downgrade an acceptable observed region',()=>{
 const e=addFailure(fixture({disposition:'acceptable_cosmetic',assessmentImpact:'cosmetic',impact:'minor',importance:'secondary'}));const c=classifyAsIs(e);assert.equal(c.decision,'PASS');assert.equal(applyPostScreening(e),'PASS');assert.equal(c.evidenceStatus,'incomplete');assert(c.incompleteReasons.length);assert.match(postScreeningReason(e,'PASS'),/已看到/)
})
test('decisive coverage gap alone is now scope only',()=>{
 const e=fixture({impact:'minor',importance:'secondary'});e.policyDecision.assessment.coverageAssessments[0].state='decisive_gap';assert.equal(decide(e),'PASS');assert.equal(classifyAsIs(e).evidenceStatus,'incomplete')
})
test('complete but borderline impact remains human review, not blanket repair -> reject',()=>{
  assert.equal(decide(fixture({importance:'secondary'})),'REVIEW');assert.equal(decide(fixture({display:'extreme_closeup'})),'REVIEW');assert.equal(decide(fixture({category:'material_discontinuity',display:'presentation'})),'REVIEW')
})
test('minor cosmetic at high confidence is acceptable; confidence is not severity',()=>{
  assert.equal(decide(fixture({impact:'minor',importance:'secondary',confidence:1})),'PASS')
  assert.equal(decide(fixture({impact:'major',confidence:.79})),'REVIEW')
})
test('uncertain major opening cannot become confirmed damage',()=>{
  const e=fixture({category:'surface_breakage',impact:'major',status:'uncertain',disposition:'unresolved'});assert.equal(decide(e),'REVIEW');addFailure(e);assert.equal(decide(e),'REVIEW');assert.deepEqual(classifyAsIs(e).supportingFindingIds,[])
})
test('actual 79999 triangles low poly, 80000 standard, unknown never zero/low-poly',()=>{
  const low=()=>fixture({category:'surface_faceting',disposition:'low_poly_simplification',assessmentImpact:'cosmetic',importance:'secondary',triangleCount:79999});assert.equal(decide(low()),'PASS')
  for(const count of [80000,null,0,-1,NaN]){const e=low();e.policyDecision.context.asset.triangleCount=count;assert.notEqual(decide(e),'PASS');assert.notEqual(classifyAsIs(e).profile,'low_poly')}
})
test('low-poly labels cannot exempt holes, texture damage, or critical contour',()=>{
  for(const category of ['surface_breakage','texture_misalignment','shape_deformation']){const e=fixture({category,disposition:'low_poly_simplification',assessmentImpact:'cosmetic'});assert.notEqual(decide(e),'PASS')}
  assert.equal(decide(fixture({category:'surface_breakage',impact:'major'})),'REJECT')
})
test('major or normal-presentation damage may reject regardless of secondary importance',()=>{
  assert.equal(decide(fixture({category:'surface_breakage',importance:'secondary',display:'presentation'})),'REJECT')
  assert.equal(decide(fixture({category:'surface_breakage',impact:'major',importance:'secondary'})),'REJECT')
})
test('two moderate findings do not automatically cause cumulative rejection; duplicate groups never double count',()=>{
  const e=fixture({importance:'secondary'});e.policyDecision.findings.push({...e.policyDecision.findings[0],findingId:'f2'});e.policyDecision.assessment.findingAssessments.push({...e.policyDecision.assessment.findingAssessments[0],findingId:'f2',groupId:'g2'});
  assert.equal(decide(e),'REVIEW');e.policyDecision.assessment.cumulativeDamage={unacceptable:true,findingIds:['f1','f2'],reason:'saved independent whole-asset damage judgment'};assert.equal(decide(e),'REJECT');e.policyDecision.assessment.findingAssessments[1].groupId='g1';assert.equal(decide(e),'REVIEW')
})
test('no valid observation or wrong frame/target cannot reject',()=>{
  for(const change of [e=>e.autonomousReview.observations[0].steps=[],e=>e.policyDecision.findings[0].frameId='invented',e=>e.policyDecision.findings[0].targetId='other',e=>e.policyDecision.findings[0].evidence='']){const e=fixture();change(e);assert.equal(decide(e),'REVIEW')}
})
test('camera failure AFTER a valid quality observation does not erase the observed defect',()=>{
  const e=fixture();e.autonomousReview.observations[0].steps[0].executionError='subsequent camera move failed';e.autonomousReview.observations[0].status='error';assert.equal(decide(e),'REJECT')
})
test('legacy joint-0 frame alias requires a saved same-target screenshot and observation',()=>{
  const e=fixture();e.policyDecision.findings[0].targetId='inspection-1';e.policyDecision.findings[0].frameId='inspection-1-joint-0';e.autonomousReview.observations.push({targetId:'inspection-1',status:'completed',steps:[{frameId:'inspection-1-inspection-light',analysis:'observed both lighting channels'}]});e.localReview={status:'completed',targets:[{id:'inspection-1',screenshot:{status:'ready',detail:'saved-frame'}}]};assert.equal(decide(e),'REJECT');e.policyDecision.findings[0].frameId='inspection-1-invented';assert.equal(decide(e),'REVIEW')
})
test('missing or duplicate findings and assessment IDs never silently pass or reject',()=>{
  const e=fixture();e.policyDecision.findings=[];assert.equal(decide(e),'REVIEW')
  const d=fixture();d.policyDecision.findings.push(copy(d.policyDecision.findings[0]));assert.equal(decide(d),'REVIEW')
  const a=fixture();a.policyDecision.assessment.findingAssessments.push(copy(a.policyDecision.assessment.findingAssessments[0]));assert.equal(decide(a),'REVIEW')
})
test('unseen geometric candidates stay scope-only, while missing resource proof is independent',()=>{
 const e=fixture({impact:'minor',importance:'secondary'});e.policyDecision.context.geometry.candidates=[{id:'opening'}];assert.equal(decide(e),'PASS');e.policyDecision.assessment.candidateAssessments=[{candidateId:'opening',status:'unresolved',reason:'not observed',findingIds:[]}];assert.equal(decide(e),'PASS');e.policyDecision.context.asset.textureCount=0;e.policyDecision.assessment.materialAssessment.designSupported=false;assert.equal(decide(e),'REVIEW')
})
test('purity, id-independence, score-independence and no network or writes',()=>{
  const beforeFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error('NO NETWORK')};try{const e=fixture();const before=JSON.stringify(e);const first=classifyAsIs(e);for(const score of [0,.69,1]){const x=copy(e);x.retentionProbability=score;x.policyDecision.rawScores.retentionProbability=score;x.modelId='random';assert.equal(decide(x),first.decision)}assert.equal(JSON.stringify(e),before);assert.deepEqual(classifyAsIs(e),first)}finally{globalThis.fetch=beforeFetch}
})
test('missing structured evidence returns no fabricated structured result',()=>{assert.equal(classifyAsIs({}),null);const e=fixture();delete e.policyDecision.assessment;assert.equal(decide(e),'REVIEW')})

test('explicit evidence-gap record is logged but not a quality verdict',()=>{
 const e=fixture({disposition:'evidence_gap',status:'uncertain'});const c=classifyAsIs(e);assert.equal(c.decision,'PASS');assert.equal(c.findings[0].acceptability,'not_observed');assert(!c.reasonCodes.includes('essential_evidence_incomplete'))
})
test('empty extra trace and orphan coverage do not erase a valid observed-quality result',()=>{
 const e=fixture({impact:'minor',importance:'secondary'});e.autonomousReview.observations.push({targetId:'local',status:'completed',steps:[]});e.policyDecision.assessment.coverageAssessments.push({targetId:'local',state:'sufficient',observed:'claimed okay',reason:'claimed okay'});assert.equal(decide(e),'PASS');e.autonomousReview.observations.pop();assert.equal(decide(e),'PASS');assert(classifyAsIs(e).incompleteReasons.length)
})
test('moderate impairment labeled cosmetic is not automatically acceptable without current impact support',()=>{
  assert.equal(decide(fixture({impact:'moderate',disposition:'acceptable_cosmetic',assessmentImpact:'cosmetic'})),'REVIEW')
})

test('no observation whatsoever still cannot fabricate a successful result',()=>{const e=fixture({impact:'minor',importance:'secondary'});e.autonomousReview.observations=[];assert.equal(decide(e),'REVIEW');assert(classifyAsIs(e).reasonCodes.includes('no_observation_result'))})
test('low global confidence caused by hidden scope does not overrule acceptable observed quality',()=>{const e=fixture({impact:'minor',importance:'secondary'});e.policyDecision.rawScores.decisionConfidence=.4;assert.equal(decide(e),'PASS')})
