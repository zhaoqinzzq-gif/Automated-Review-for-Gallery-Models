import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {getVisualQualityScore}=await import('../src/galleryEvaluation.ts')
const {calculateEvidenceAppeal}=await import('../src/appealFormula.ts')
const {completePolicyEvaluation}=await import('../src/assessmentPolicy.ts')
const {toGalleryEvaluation}=await import('../src/autonomousReview.ts')
const {fixture}=await import('./fixtures/appeal-evidence-input.mjs')
const flowerDimensions={contour:.91,shape:.88,surface:.85,material:.88,multiview:.91}
function prepare(issues=[]){
 const f=fixture({issues});f.raw.dimensions={...flowerDimensions}
 Object.assign(f.context.geometry,{status:'ready',truncated:false})
 const traces=[{targetId:'whole-model',region:'global',status:'completed',steps:[{frameId:'global-front',analysis:'observed global'}]},...f.findings.map(x=>({targetId:x.targetId,region:x.region,status:'completed',steps:[{frameId:x.frameId,analysis:'observed detail'}]}))]
 f.assessment.coverageAssessments=traces.map(t=>({targetId:t.targetId,state:'sufficient',observed:'valid observation',missing:'',reason:'observed'}))
 const evaluation=toGalleryEvaluation({summary:'fixture',designIntent:'fixture',materialStyle:'detailed',dimensions:f.raw.dimensions,findings:f.findings},f.frames,traces,f.targets,true)
 const breakdown=calculateEvidenceAppeal(f)
 return {f,traces,evaluation,breakdown}
}
function finish(x){return completePolicyEvaluation({...x.evaluation,appealScoreBreakdown:x.breakdown},x.f.assessment,x.f.context,x.f.findings,x.traces,{retentionProbability:.89,appealScore:.99,decisionConfidence:.88})}
test('nonuniform five dimensions reproduce the .8851/.8854 bug and new reports store one base',()=>{
 const x=prepare();assert.equal(x.evaluation.visualScore,.8851);assert.equal(x.breakdown.weightedBase,.8854)
 const before=JSON.stringify(x);const result=finish(x)
 assert.equal(result.visualScore,.8854);assert.equal(result.appealScore,.8854)
 assert.deepEqual(result.dimensions.map(d=>d.weight),[20,24,20,18,18])
 assert.deepEqual(result.dimensions.map(d=>d.value),Object.values(flowerDimensions))
 assert.equal(result.policyDecision.rawScores.appealScore,result.appealScore)
 assert.equal(JSON.stringify(x),before,'do not mutate input or saved source report')
 const saved=JSON.parse(JSON.stringify(result));assert.equal(saved.visualScore,saved.appealScoreBreakdown.weightedBase)
})
test('deductions reduce final appeal from the SAME visual base',()=>{
 const x=prepare([{impact:'minor',assessment:{disposition:'acceptable_cosmetic',impact:'cosmetic'}}]);const result=finish(x)
 assert.equal(result.visualScore,.8854);assert.equal(result.appealScoreBreakdown.totalPenalty,.04);assert.equal(result.appealScore,.8454)
 assert.equal(getVisualQualityScore(result),.8854);assert(result.appealScore<=result.visualScore)
})
test('existing formula reports display already saved base without recomputing or changing history',()=>{
 const x=prepare();const old={...x.evaluation,appealScore:x.breakdown.finalScore,appealScoreBreakdown:x.breakdown}
 const before=JSON.stringify(old);assert.equal(old.visualScore,.8851);assert.equal(getVisualQualityScore(old),.8854);assert.equal(JSON.stringify(old),before)
 const differentRaw={...old,dimensions:old.dimensions.map(d=>({...d,value:0}))};assert.equal(getVisualQualityScore(differentRaw),.8854,'read saved base rather than re-score raw dimensions')
 assert.equal(getVisualQualityScore({...old,appealScoreBreakdown:{...old.appealScoreBreakdown,weightedBase:0}}),0,'zero is a valid saved base')
})
test('legacy reports without formula keep their stored visual score and weights',()=>{
 const x=prepare();assert.equal(getVisualQualityScore(x.evaluation),.8851)
 const old=completePolicyEvaluation(x.evaluation,x.f.assessment,x.f.context,x.f.findings,x.traces,{retentionProbability:.89,appealScore:.90,decisionConfidence:.88})
 assert.equal(old.visualScore,.8851);assert.deepEqual(old.dimensions.map(d=>d.weight),[18,24,17,25,16]);assert.equal(old.appealScore,.90)
})
