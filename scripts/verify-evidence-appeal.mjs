import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appealFormulaVersion, appealWeights, appealPenaltyRules, validateAppealEvidence, calculateEvidenceAppeal } from '../src/appealFormula.ts'
import {fixture} from './fixtures/appeal-evidence-input.mjs'
const calculate=o=>calculateEvidenceAppeal(fixture(o))
test('final score uses existing five dimensions and fixed rules without AI appeal input',()=>{
 const f=fixture();f.raw.dimensions.shape=.5
 const b=calculateEvidenceAppeal(f)
 assert.equal(b.version,appealFormulaVersion);assert.equal(b.weightedBase,.88);assert.equal(b.scaledBase,.88);assert.equal(b.finalScore,.88);assert.equal(b.baseMultiplier,1);assert.equal(b.colorAdjustment.value,0)
 assert.equal(Object.hasOwn(b,'aiEstimatedAppeal'),false)
 assert.deepEqual(appealWeights,{contour:.2,shape:.24,surface:.2,material:.18,multiview:.18})
})
test('tier table covers every previous penalty family and retains no-colour 0.4',()=>{assert.equal(appealPenaltyRules.no_texture.points,.4);assert(Object.keys(appealPenaltyRules).length>=73)})
const mappings=[
 ['key_texture_damage','texture_misalignment',false,'key_region_texture_damage_review'],['projection_damage','texture_projection_damage',false,'texture_projection_damage_review'],
 ['texture_blur','texture_blur',false,'texture_blur_review'],['texture_stretch','texture_stretch',false,'texture_stretch_review'],['texture_seam','texture_seam',false,'texture_seam_review'],
 ['surface_faceting','surface_faceting',false,'surface_faceting_review'],['shape_intersection','component_intersection',false,'shape_intersection_review'],['floating_component','component_floating',false,'floating_component_review'],
 ['hole_or_open_boundary','surface_breakage',false,'hole_or_open_boundary_review'],['silhouette_fragment','component_missing',false,'silhouette_fragment_review'],['silhouette_break','component_disconnected',false,'silhouette_break_review'],['back_detail_drop','backside_incomplete',false,'back_detail_drop_review'],
 ['key_texture_damage','texture_projection_damage',true,'key_region_texture_damage_reject'],['face_blur','texture_blur',true,'face_blur_reject'],['front_large_blur','texture_blur',true,'front_large_blur_reject'],
 ['missing_texture_regions','texture_missing',true,'missing_texture_regions_reject'],['normal_shading_error','normal_shading_failure',true,'normal_shading_error_reject'],['black_surface','normal_shading_failure',true,'black_surface_reject'],
]
for(const [kind,category,severe,code] of mappings)test('confirmed '+kind+' maps to '+code,()=>{
 const b=calculate({issues:[{kind,category,targetKind:'face',impact:severe?'major':'moderate',assessment:{importance:'critical',impact:severe?'unacceptable':'cosmetic',disposition:severe?'defect':'acceptable_cosmetic',display:kind==='front_large_blur'?'presentation':'key_detail'}}]})
 assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].code,severe?kind+'_hard_reject':code);assert.equal(b.totalPenalty,appealPenaltyRules[severe?kind+'_hard_reject':code].points);assert.equal(b.deductions[0].findingIds[0],'f0')
})
test('one damage group cannot incur both face and generic blur penalties',()=>{
 const b=calculate({issues:[{groupId:'same',kind:'face_blur',targetKind:'face',impact:'major',assessment:{impact:'unacceptable'}},{groupId:'same'}]})
 assert.equal(b.totalPenalty,.55);assert.equal(b.excluded.length,1)
})
test('same rule on multiple unrelated regions still charges once, all evidence retained',()=>{
 const b=calculate({issues:[{},{}]});assert.equal(b.totalPenalty,.08);assert.deepEqual(b.deductions[0].findingIds,['f0','f1']);assert.equal(b.deductions[0].frameIds.length,2)
})
test('different confirmed damage groups charge their own distinct rules',()=>{
 const b=calculate({issues:[{}, {category:'texture_seam',kind:'texture_seam'}]});assert.equal(b.totalPenalty,.14);assert.equal(b.finalScore,.86)
})
test('intentional, reasonable low-poly, missing evidence, uncertain and low-confidence cases do not charge',()=>{
 for(const disposition of ['intentional_design','low_poly_simplification','evidence_gap','unresolved']){
  const b=calculate({issues:[{assessment:{disposition}}]});assert.equal(b.totalPenalty,0);assert.equal(b.excluded.length,1)
 }
 assert.equal(calculate({issues:[{status:'uncertain'}]}).totalPenalty,0)
 assert.equal(calculate({issues:[{assessment:{confidence:.79}}]}).totalPenalty,0)
 assert.equal(calculate({issues:[{assessment:{disposition:'acceptable_cosmetic',impact:'cosmetic'}}]}).totalPenalty,.08)
})
test('explicit colour/vertex colour are not mistaken for default white model',()=>{
 for(const field of ['explicitColorSurfaces','vertexColorSurfaces']){
  const f=fixture();Object.assign(f.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,[field]:1});const b=calculateEvidenceAppeal(f)
  assert.equal(b.finalScore,1);assert.equal(b.colorAdjustment.value,0);assert.equal(b.totalPenalty,0)
 }
 const f=fixture();Object.assign(f.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,uncoloredSurfaces:1});const b=calculateEvidenceAppeal(f)
 assert.equal(b.colorAdjustment.value,0);assert.equal(b.totalPenalty,.4);assert.equal(b.finalScore,.6);assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].code,'no_texture')
})
test('unknown resources do not invent absent colour; normal maps cannot grant a bonus',()=>{
 const f=fixture();delete f.context.materialResources;let b=calculateEvidenceAppeal(f);assert.equal(b.colorAdjustment.value,0);assert.equal(b.totalPenalty,0)
 const g=fixture();Object.assign(g.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,auxiliaryTextureCount:1,undefinedColorSurfaces:1});b=calculateEvidenceAppeal(g);assert.equal(b.colorAdjustment.value,0);assert.equal(b.totalPenalty,0)
})
test('whole-model absence is not charged again as an image texture-missing defect',()=>{
 const f=fixture({issues:[{category:'texture_missing',kind:'missing_texture_regions',impact:'major',assessment:{importance:'critical',impact:'unacceptable'}}]})
 Object.assign(f.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,uncoloredSurfaces:1})
 const b=calculateEvidenceAppeal(f)
 assert.equal(b.totalPenalty,.4);assert.equal(b.deductions.length,1);assert.equal(b.deductions[0].code,'no_texture');assert.equal(b.finalScore,.6)
 assert.match(b.excluded[0].reason,/不叠加/)
})
test('resource colour is a requirement, never a bonus, and broken references retain independent admission',async()=>{
 const {materialAdmission}=await import('../src/materialResourceAudit.ts')
 const f=fixture();assert.equal(calculateEvidenceAppeal(f).finalScore,1)
 for(const field of ['brokenColorSurfaces','missingUvSurfaces']){
  const g=fixture();g.context.materialResources[field]=1;g.assessment.materialAssessment.designSupported=true
  assert.equal(calculateEvidenceAppeal(g).totalPenalty,.4)
  assert.equal(materialAdmission(g.context.materialResources).action,'reject','AI design statement cannot excuse broken local data')
 }
 const bare=fixture();Object.assign(bare.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,uncoloredSurfaces:1})
 assert.equal(materialAdmission(bare.context.materialResources).action,'reject')
 assert.equal(calculateEvidenceAppeal(bare).finalScore,.6)
 const mono=fixture();Object.assign(mono.context.materialResources,{colorTextureCount:0,texturedSurfaces:0,explicitColorSurfaces:1})
 assert.equal(materialAdmission(mono.context.materialResources).action,'allow')
 assert.equal(calculateEvidenceAppeal(mono).finalScore,1)
})
test('incompatible, invented or missing evidence fails instead of silently using AI score',()=>{
 const f=fixture({issues:[{}]});f.raw.appealPenaltyFacts[0].findingId='fake';assert.throws(()=>calculateEvidenceAppeal(f),/引用/)
 const g=fixture({issues:[{}]});g.raw.appealPenaltyFacts[0].kind='surface_faceting';assert.equal(calculateEvidenceAppeal(g).deductions[0].kind,'texture_blur')
 const h=fixture({issues:[{}]});h.raw.appealScore=.99;assert.throws(()=>calculateEvidenceAppeal(h),/不接收AI/)
 const j=fixture({issues:[{}]});j.frames[1].screenshot.status='failed';assert.throws(()=>calculateEvidenceAppeal(j),/通道|帧/)
 const k=fixture({issues:[{}]});k.raw.appealPenaltyFacts=[];assert.throws(()=>calculateEvidenceAppeal(k),/覆盖/)
 const n=fixture({issues:[{}]});n.raw.appealPenaltyFacts[0].kind='none';assert.equal(calculateEvidenceAppeal(n).deductions[0].kind,'texture_blur')
 const o=fixture({issues:[{kind:'face_blur'}]});assert.equal(calculateEvidenceAppeal(o).deductions[0].code,'texture_blur_review')
 assert.throws(()=>validateAppealEvidence({},[]),/五维/)
})
test('bounds, deterministic recompute and source immutability',()=>{
 const f=fixture({value:.1,issues:[{kind:'face_blur',targetKind:'face',impact:'major',assessment:{impact:'unacceptable'}}]});const before=JSON.stringify(f)
 assert.equal(calculateEvidenceAppeal(f).finalScore,0);assert.deepEqual(calculateEvidenceAppeal(f),calculateEvidenceAppeal(f));assert.equal(JSON.stringify(f),before)
})
test('save complete formula breakdown without an extra AI request',async()=>{
 const {writeV2Record,readV2Record}=await import('../evaluationFiles.ts');const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');fs.mkdirSync(path.join(root,'.verification'),{recursive:true});const dir=fs.mkdtempSync(path.join(root,'.verification/appeal-store-'))
 fs.mkdirSync(path.join(dir,'evaluation-store-v2'),{recursive:true});fs.writeFileSync(path.join(dir,'evaluation-store-v2/index.json'),JSON.stringify({version:2,entries:{}}))
 const breakdown=calculate({issues:[{}]});const record={fileName:'synthetic.glb',evaluation:{appealScore:breakdown.finalScore,appealScoreBreakdown:breakdown}}
 writeV2Record(dir,record);assert.deepEqual(readV2Record(dir,'synthetic.glb'),record)
})
