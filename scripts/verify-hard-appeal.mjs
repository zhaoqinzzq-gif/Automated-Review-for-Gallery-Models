import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(s.startsWith('./')||s.startsWith('../'))&&!path.extname(s))return n(s+'.ts',c);throw e}}})
const {calculateEvidenceAppeal}=await import('../src/appealFormula.ts')
const {appealPenaltyTiers,hardRejectPenalty,minimumHardRejectDeduction}=await import('../src/appealPenaltyPolicy.ts')
const {confirmedDamageRejection}=await import('../src/asIsClassification.ts')
const {fixture}=await import('./fixtures/appeal-evidence-input.mjs')
for(const [kind,r]of Object.entries(appealPenaltyTiers))test('hard rejection '+kind+' never costs less than .40 or severe tier',()=>{const p=hardRejectPenalty(kind);assert.equal(p.points,Math.max(.40,r.values[2]));assert(p.points>=minimumHardRejectDeduction)})
test('normal-presentation moderate structural damage uses SAME hard gate as classification',()=>{
 const f=fixture({issues:[{category:'surface_breakage',kind:'silhouette_fragment',impact:'moderate',assessment:{display:'presentation',impact:'repair',importance:'secondary'}}]})
 const a=f.assessment.findingAssessments[0];assert.equal(confirmedDamageRejection(f.findings[0],a).code,'presentation_damage')
 const b=calculateEvidenceAppeal(f);assert.equal(b.totalPenalty,.45);assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].originalSeverity,'moderate');assert.equal(b.deductions[0].hardRuleCode,'presentation_damage');assert.equal(b.deductions[0].hardReject,true)
})
test('critical detail moderate damage hard-rejects, noncritical moderate detail stays ordinary',()=>{
 const f=fixture({issues:[{impact:'moderate',assessment:{importance:'critical',display:'key_detail',impact:'repair'}}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,.4)
 f.assessment.findingAssessments[0].importance='secondary';assert.equal(calculateEvidenceAppeal(f).totalPenalty,.08)
})
test('cosmetic, uncertain, normal design, semantic conflict and extreme closeup do not acquire a hard gate',()=>{
 for(const change of [{disposition:'acceptable_cosmetic',impact:'cosmetic'},{disposition:'intentional_design'},{disposition:'unresolved'},{display:'extreme_closeup'}]){
  const f=fixture({issues:[{impact:'moderate',assessment:{display:'presentation',...change}}]});assert(!calculateEvidenceAppeal(f).deductions.some(d=>d.hardReject))
 }
 const f=fixture({issues:[{status:'uncertain',impact:'major'}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,0)
 const g=fixture({issues:[{impact:'moderate',assessment:{display:'presentation'}}]});g.assessment.assessmentConflicts=[{findingId:'f0',code:'structural_cosmetic_conflict'}];assert(!calculateEvidenceAppeal(g).deductions[0].hardReject)
})
test('cumulative hard damage counts prior charges and only adds missing difference, never doubles .40',()=>{
 const f=fixture({issues:[{impact:'moderate'},{category:'texture_stretch',kind:'texture_stretch',impact:'moderate'}]})
 f.assessment.cumulativeDamage={unacceptable:true,findingIds:['f0','f1'],reason:'independent visible damage together unacceptable'}
 const b=calculateEvidenceAppeal(f);assert.equal(b.totalPenalty,.4);assert.equal(b.deductions.find(d=>d.code==='cumulative_damage_hard_reject').points,.24)
 f.assessment.findingAssessments[1].groupId=f.assessment.findingAssessments[0].groupId;assert(!calculateEvidenceAppeal(f).deductions.some(d=>d.code==='cumulative_damage_hard_reject'))
})
test('broken bound colour resources/UV have one local hard charge and no duplicate missing-texture image charge',()=>{
 const f=fixture({issues:[{category:'texture_missing',kind:'texture_missing',impact:'moderate'}]});f.context.materialResources.brokenColorSurfaces=1
 const b=calculateEvidenceAppeal(f);assert.equal(b.totalPenalty,.4);assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].source,'local_resource');assert.equal(b.deductions[0].hardRuleCode,'broken_color_resource')
 const g=fixture();g.context.materialResources.missingUvSurfaces=1;assert.equal(calculateEvidenceAppeal(g).totalPenalty,.4)
})
test('existing mild role-model penalties remain .02 + .02',()=>{
 const f=fixture({issues:[{category:'normal_shading_failure',kind:'normal_shading_error',impact:'minor',assessment:{disposition:'acceptable_cosmetic',impact:'cosmetic'}},{category:'shape_deformation',kind:'shape_deformation',impact:'minor',assessment:{disposition:'acceptable_cosmetic',impact:'cosmetic'}}]});assert.equal(calculateEvidenceAppeal(f).totalPenalty,.04)
})
