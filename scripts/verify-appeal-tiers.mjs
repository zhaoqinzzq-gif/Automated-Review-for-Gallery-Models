import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {galleryIssueCategories}=await import('../src/galleryEvaluation.ts')
const {appealPenaltyTiers,defaultPenaltyKinds,tieredPenalty}=await import('../src/appealPenaltyPolicy.ts')
const {calculateEvidenceAppeal}=await import('../src/appealFormula.ts')
const {validateDecisionAssessment,completePolicyEvaluation}=await import('../src/assessmentPolicy.ts')
const {toGalleryEvaluation}=await import('../src/autonomousReview.ts')
const {fixture}=await import('./fixtures/appeal-evidence-input.mjs')
const severities=['minor','moderate','major']
test('objective damage categories retain tiers; composition has one fixed confirmation penalty',()=>{
 assert.equal(Object.keys(defaultPenaltyKinds).length,galleryIssueCategories.length-1)
 for(const category of galleryIssueCategories.filter(c=>c!=='design_intent_uncertain')){
  const kind=defaultPenaltyKinds[category],rule=appealPenaltyTiers[kind]
  assert(rule,category);if(category==='multiview_subject_duplication'){assert.deepEqual(rule.values,[.4,.4,.4]);continue}assert(rule.values[0]>0);assert(rule.values[0]<rule.values[1]&&rule.values[1]<rule.values[2],kind)
 }
})
for(const [kind,rule] of Object.entries(appealPenaltyTiers).filter(([kind])=>kind!=='multiview_subject_duplication'))for(const [i,impact] of severities.entries())test(kind+' '+impact+' has evidence-backed fixed deduction even if acceptable',()=>{
 const f=fixture({issues:[{category:rule.categories[0],kind,impact,targetKind:kind==='face_blur'?'face':'other',assessment:{importance:'critical',disposition:'acceptable_cosmetic',impact:'cosmetic',display:kind==='front_large_blur'?'presentation':'key_detail'}}]})
 const b=calculateEvidenceAppeal(f)
 assert.equal(b.deductions[0].code,rule.codes[i]);assert.equal(b.totalPenalty,rule.values[i]);assert.equal(b.deductions[0].severity,impact)
})
test('same damage group charges only highest, same family highest across severities, different families add',()=>{
 let f=fixture({issues:[{impact:'minor'},{impact:'major'}]});let b=calculateEvidenceAppeal(f)
 assert.equal(b.totalPenalty,.4);assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].findingIds.length,2)
 f=fixture({issues:[{category:'normal_shading_failure',kind:'normal_shading_error',impact:'minor'},{category:'shape_deformation',kind:'shape_deformation',impact:'minor'}]});b=calculateEvidenceAppeal(f);assert.equal(b.totalPenalty,.04);assert.equal(b.deductions.length,2)
 f.assessment.findingAssessments.forEach(a=>a.groupId='same');assert.equal(calculateEvidenceAppeal(f).totalPenalty,.02)
})
test('confirmed cosmetic does not exempt, uncertain/design/valid low-poly still do',()=>{
 for(const disposition of ['defect','acceptable_cosmetic']){const f=fixture({issues:[{category:'shape_deformation',kind:'shape_deformation',impact:'minor',assessment:{disposition}}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,.02)}
 for(const disposition of ['intentional_design','low_poly_simplification','evidence_gap','unresolved']){const f=fixture({issues:[{assessment:{disposition}}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,0)}
 const f=fixture({issues:[{status:'uncertain'}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,0)
})
test('extreme closeup cannot invoke severe score and unsupported specialisations fall back to category',()=>{
 const f=fixture({issues:[{impact:'major',assessment:{display:'extreme_closeup'}}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,.08)
 const g=fixture({issues:[{kind:'key_texture_damage',assessment:{importance:'secondary'}}]});assert.equal(calculateEvidenceAppeal(g).deductions[0].kind,'texture_blur')
})
function conflictFixture({category='surface_breakage',impact='minor',status='confirmed',disposition='acceptable_cosmetic'}={}){
 const f=fixture({issues:[{category,kind:defaultPenaltyKinds[category],impact,status,assessment:{disposition,impact:'cosmetic'}}]})
 const traces=[{targetId:'whole-model',status:'completed',steps:[{frameId:'global-front',analysis:'observed global'}]},...f.findings.map(x=>({targetId:x.targetId,status:'completed',steps:[{frameId:x.frameId,analysis:'confirmed observed detail'}]}))]
 f.context.geometry.status='ready';f.context.geometry.truncated=false
 f.assessment.coverageAssessments=traces.map(t=>({targetId:t.targetId,state:'sufficient',observed:'observed',missing:'',reason:'known view'}))
 return {f,traces}
}
test('synthetic conflicting-evidence case saves full evidence as REVIEW, charges confirmed issue, never fabricates PASS',()=>{
 const {f,traces}=conflictFixture();const before=JSON.stringify(f)
 const assessment=validateDecisionAssessment(f.assessment,f.findings,traces,f.context)
 assert.equal(assessment.assessmentConflicts[0].code,'structural_cosmetic_conflict');assert.equal(JSON.stringify(f),before)
 const b=calculateEvidenceAppeal({...f,assessment});assert.equal(b.totalPenalty,.04)
 let e=toGalleryEvaluation({summary:'fixture',designIntent:'fixture',materialStyle:'detailed',dimensions:f.raw.dimensions,findings:f.findings},f.frames,traces,f.targets,true)
 e.appealScoreBreakdown=b
 e=completePolicyEvaluation(e,assessment,f.context,f.findings,traces,{retentionProbability:.99,appealScore:1,decisionConfidence:.99})
 assert.equal(e.eligibilityDecision,'REVIEW');assert.equal(e.appealScore,.96);assert.equal(e.policyDecision.assessment.assessmentConflicts.length,1);assert(e.policyDecision.reasonCodes.includes('assessment_conflict'))
 const roundtrip=JSON.parse(JSON.stringify(e));assert.deepEqual(roundtrip.policyDecision.assessment.assessmentConflicts,e.policyDecision.assessment.assessmentConflicts)
})
test('summary cannot upgrade uncertainty; independent material rejection still wins over conflict',()=>{
 const {f,traces}=conflictFixture({status:'uncertain'});const a=validateDecisionAssessment(f.assessment,f.findings,traces,f.context)
 assert(a.assessmentConflicts.some(c=>c.code==='unconfirmed_upgrade'));assert.equal(calculateEvidenceAppeal({...f,assessment:a}).totalPenalty,0)
 const {f:g,traces:t}=conflictFixture();g.context.materialResources.brokenColorSurfaces=1
 const b=calculateEvidenceAppeal(g);let e=toGalleryEvaluation({summary:'fixture',designIntent:'fixture',materialStyle:'detailed',dimensions:g.raw.dimensions,findings:g.findings},g.frames,t,g.targets,true);e.appealScoreBreakdown=b
 e=completePolicyEvaluation(e,g.assessment,g.context,g.findings,t,{retentionProbability:.99,appealScore:1,decisionConfidence:.99});assert.equal(e.eligibilityDecision,'REJECT')
})
test('wrong IDs, invalid fields and false evidence still fail closed rather than being downgraded to conflict',()=>{
 const {f,traces}=conflictFixture();f.assessment.findingAssessments[0].findingId='invented';assert.throws(()=>validateDecisionAssessment(f.assessment,f.findings,traces,f.context),/覆盖/)
 const {f:g,traces:t}=conflictFixture();g.assessment.findingAssessments[0].confidence=2;assert.throws(()=>validateDecisionAssessment(g.assessment,g.findings,t,g.context),/无效/)
 const {f:h}=conflictFixture();h.frames[1].screenshot.geometry=undefined;h.findings[0].comparison='geometry';assert.throws(()=>calculateEvidenceAppeal(h),/通道/)
})

test('semantic subtype mismatch/none uses original confirmed category, but preserves evidence and cannot hide deduction',()=>{
 for(const kind of ['none','surface_faceting']){const f=fixture({issues:[{impact:'minor'}]});f.raw.appealPenaltyFacts[0].kind=kind;const b=calculateEvidenceAppeal(f);assert.equal(b.totalPenalty,.04);assert.equal(b.deductions[0].kind,'texture_blur');assert.match(b.deductions[0].reason,/原类别/)}
})
