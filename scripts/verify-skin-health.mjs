import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { registerHooks } from 'node:module'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const { scoreSkeletonHealth, assessSkinHealth, buildArmatureAudits } = await import('../src/skinHealthScore.ts')
const { auditWeightMesh, summarizeSkinWeights } = await import('../src/skinWeightAudit.ts')
const { skinDecisionFor, skinDowngradeReason } = await import('../src/skinWeightPolicy.ts')
const { sourceSkinAuditPlugin } = await import('../src/gltfSkinAudit.ts')
const { auditFbxSkinWeights } = await import('../src/fbxSkinAudit.ts')
const { loadModelAsset } = await import('../src/modelAssetLoader.ts')
const { glb, fbx } = await import('./fixtures/skin-health-source.mjs')
const health = (changes={}) => ({unbound_vertex_ratio:0,unnormalized_weight_ratio:0,over_influenced_vertex_ratio:0,isolated_bone_count:0,...changes})
const arm = (changes={},h={}) => ({id:'a',bone_count:10,skinned_vertex_total:100,skin_health:health(h),...changes})
const score = (h={},changes={}) => scoreSkeletonHealth({skin_health_by_armature:[arm(changes,h)]})
const audit = values => summarizeSkinWeights('gltf_accessor',[auditWeightMesh({id:'m',source:'gltf_accessor',vertexCount:values.length,jointCount:5,influences:i=>values[i]})],undefined,[{id:'a',meshIds:['m'],boneCount:5,isolatedBoneCount:0}])
const goodAudit=()=>audit([[{joint:0,weight:1}]])
const badAudit=()=>audit([[]])

test('zero defects = 100; exact strict trigger thresholds do not deduct',()=>{
 assert.equal(score().score,100)
 const q=score({unbound_vertex_ratio:.01,unnormalized_weight_ratio:.02,over_influenced_vertex_ratio:.02})
 assert.equal(q.score,100);assert(q.armatures[0].penalties.every(p=>!p.triggered));assert.equal(q.quality,'good')
})
test('fraction units and each penalty match the user formula',()=>{
 for(const [key,ratio,multiplier] of [['unbound_vertex_ratio',.1,60],['unnormalized_weight_ratio',.2,30],['over_influenced_vertex_ratio',.4,15]])assert.equal(score({[key]:ratio}).score,100-ratio*multiplier)
 assert.equal(score({isolated_bone_count:6}).score,94)
 assert.equal(score({isolated_bone_count:1},{bone_count:1}).score,100)
 assert.equal(score({unbound_vertex_ratio:1,unnormalized_weight_ratio:1,over_influenced_vertex_ratio:1,isolated_bone_count:10}).score,0)
 assert.equal(score({unbound_vertex_ratio:.02}).score,98.8,'2% is 0.02, not 2 and not 120 penalty points')
})
test('95 is inclusive; do not round a failing result up to 95',()=>{
 assert.equal(score({isolated_bone_count:1},{bone_count:2}).score,95)
 assert.equal(score({isolated_bone_count:1},{bone_count:2}).quality,'good')
 const q=score({unbound_vertex_ratio:.08334});assert(q.score<95);assert.equal(q.score.toFixed(2),'95.00');assert.equal(q.quality,'bad')
})
test('multiple skeletons score independently before vertex-weighted averaging',()=>{
 const q=scoreSkeletonHealth({skin_health_by_armature:[arm({id:'a',skinned_vertex_total:100}),arm({id:'b',skinned_vertex_total:300},{unbound_vertex_ratio:.2})]})
 assert.equal(q.armatures[1].score,88);assert.equal(q.score,91);assert.equal(q.quality,'bad')
 const threshold=scoreSkeletonHealth({skin_health_by_armature:[arm({id:'a',skinned_vertex_total:1}),arm({id:'b',skinned_vertex_total:2},{isolated_bone_count:3})]})
 assert.equal(threshold.score,98)
})
test('zero-vertex armature falls back to bone-count weight',()=>{
 const q=scoreSkeletonHealth({skin_health_by_armature:[arm({id:'a',skinned_vertex_total:10}),arm({id:'b',skinned_vertex_total:0,bone_count:10},{isolated_bone_count:10})]})
 assert.equal(q.score,95);assert.equal(q.armatures[1].weightBasis,'bones')
})
test('scene fallback only when there are no details; invalid details do not fall back',()=>{
 const scene={bone_count:10,skinned_vertex_total:100,skin_health:health({unbound_vertex_ratio:.1})}
 assert.equal(scoreSkeletonHealth(scene).score,94)
 assert.equal(scoreSkeletonHealth({...scene,skin_health_by_armature:[]}).score,94)
 assert.equal(scoreSkeletonHealth({...scene,skin_health_by_armature:[arm()]}).score,100)
 assert.equal(scoreSkeletonHealth({...scene,skin_health_by_armature:[{id:'broken'}]}).status,'unavailable')
})
test('missing, nonfinite, out-of-range, percentage, fractional/negative counts rejected',()=>{
 for(const n of [NaN,Infinity,-.1,2,undefined,'0.1'])assert.equal(score({unbound_vertex_ratio:n}).status,'unavailable')
 for(const n of [-1,1.5,11,NaN])assert.equal(score({isolated_bone_count:n}).status,'unavailable')
 for(const n of [-1,1.5,NaN,undefined])assert.equal(score({}, {skinned_vertex_total:n}).status,'unavailable')
 assert.equal(scoreSkeletonHealth({skin_health_by_armature:[arm(),arm()]}).status,'unavailable')
 assert.equal(score({}, {skinned_vertex_total:0,bone_count:0}).status,'not_applicable')
 assert.equal(score({}, {bone_count:0}).status,'unavailable')
 assert.equal(score({unbound_vertex_ratio:.2},{skinned_vertex_total:0}).status,'unavailable')
})
test('unbound union counts missing and zero weight only once, extra influences counted before trimming',()=>{
 const a=audit([null,[],[{joint:0,weight:0}],[{joint:0,weight:1}],Array.from({length:5},(_,joint)=>({joint,weight:.2}))])
 assert.equal(a.meshes[0].unboundVertices,3)
 assert.equal(a.meshes[0].moreThanFourInfluenceVertices,1)
 const q=assessSkinHealth(a);assert.equal(q.score,61)
 assert.equal(q.armatures[0].penalties[0].value,.6)
})
test('corruption outside four metrics never returns a misleading good verdict',()=>{
 for(const values of [[{joint:0,weight:NaN}],[{joint:8,weight:1}],[{joint:0,weight:-.1},{joint:1,weight:1.1}],[{joint:0,weight:.5},{joint:0,weight:.5}]])assert.equal(assessSkinHealth(audit([values])).status,'unavailable')
 const a=goodAudit();a.meshes[0].bindingErrors.push('bad matrix');assert.equal(assessSkinHealth(a).quality,null)
})
test('old/incomplete/failed/static records do not get synthetic 100 or change classification',()=>{
 for(const a of [undefined,{...goodAudit(),armatures:undefined},{...goodAudit(),status:'unavailable'},{...goodAudit(),status:'not_applicable'}]){
  assert.equal(assessSkinHealth(a).quality,null)
  for(const base of ['PASS','REVIEW','REJECT'])assert.equal(skinDecisionFor(base,a).decision,base)
 }
 const a=goodAudit();delete a.meshes[0].unboundVertices;assert.equal(assessSkinHealth(a).status,'unavailable')
})
test('good never upgrades; bad only downgrades once from original base; no source mutation',()=>{
 for(const base of ['PASS','REVIEW','REJECT']){
  const a=badAudit(),before=JSON.stringify(a);const expected=base==='PASS'?'REVIEW':'REJECT'
  assert.equal(skinDecisionFor(base,goodAudit()).decision,base)
  assert.equal(skinDecisionFor(base,a).decision,expected)
  assert.equal(skinDecisionFor(base,a).decision,expected)
  assert.equal(JSON.stringify(a),before)
  if(base!=='REJECT')assert.match(skinDowngradeReason(base,a),/仅降一级/)
 }
})
test('mesh and bone mappings cannot omit, duplicate or silently ignore metrics',()=>{
 const a=goodAudit();a.armatures[0].meshIds=[];assert.equal(assessSkinHealth(a).status,'unavailable')
 const b=goodAudit();b.armatures.push({...b.armatures[0],id:'b'});assert.equal(assessSkinHealth(b).status,'unavailable')
 const c=goodAudit();c.meshes[0].checkedVertices=0;assert.equal(assessSkinHealth(c).status,'unavailable')
})
test('hierarchy isolation is not zero-weight usage; intermediary transforms bridge bones',()=>{
 const seeds=[{id:'a',meshIds:['m'],bones:['root','child','isolated']}]
 const groups=buildArmatureAudits(seeds,new Map([['child','helper'],['helper','root']]))
 assert.equal(groups[0].boneCount,3);assert.equal(groups[0].isolatedBoneCount,1)
 assert.throws(()=>buildArmatureAudits(seeds,new Map([['root','child'],['child','root']])),/循环/)
})
test('shared-joint skins merge once, distinct skeletons remain separate',()=>{
 const groups=buildArmatureAudits([{id:'a',meshIds:['m1'],bones:['a','b']},{id:'b',meshIds:['m2'],bones:['c','d']},{id:'bridge',meshIds:['m3'],bones:['b','c']},{id:'separate',meshIds:['m4'],bones:['e']}],new Map([['b','a'],['c','b'],['d','c']]))
 assert.equal(groups.length,2);assert.equal(groups[0].boneCount,4);assert.equal(groups[0].meshIds.length,3);assert.equal(groups[0].isolatedBoneCount,0)
})
test('glTF raw accessor integration groups shared skins and independent rigs',async()=>{
 const attr={POSITION:0,JOINTS_0:1,WEIGHTS_0:2}
 const parser={json:{scene:0,scenes:[{nodes:[0,2,3,4,6]}],nodes:[{children:[1]},{},{skin:0,mesh:0},{skin:1,mesh:0},{children:[5]},{},{skin:2,mesh:0}],skins:[{joints:[0,1]},{joints:[0,1]},{joints:[4,5]}],meshes:[{primitives:[{attributes:attr}]}],accessors:[{type:'VEC3',componentType:5126},{type:'VEC4',componentType:5123},{type:'VEC4',componentType:5126}]},async getDependency(_,i){return {count:3,itemSize:i?4:3,getComponent:(_v,c)=>i===2?(c===0?1:0):0}}}
 let a;await sourceSkinAuditPlugin(x=>{a=x})(parser).beforeRoot()
 assert.equal(a.status,'ready');assert.equal(a.armatures.length,2);assert.equal(a.armatures.find(x=>x.meshIds.length===2).meshIds.length,2);assert.equal(assessSkinHealth(a).score,100)
})
test('binary FBX raw weights integrate with the new score',()=>{
 const clean=auditFbxSkinWeights(fbx([1,1,1]));assert.equal(assessSkinHealth(clean).score,100)
 const broken=auditFbxSkinWeights(fbx([1,0,.5]));const q=assessSkinHealth(broken)
 assert.equal(q.score,70);assert.equal(q.quality,'bad');assert.equal(q.armatures[0].penalties[0].value,1/3)
 assert.equal(assessSkinHealth(auditFbxSkinWeights(Buffer.from('; ASCII FBX'))).status,'unavailable')
})
test('actual GLTF loader preserves raw data through automatic normalization',async()=>{
 const oldFetch=globalThis.fetch,oldWindow=globalThis.window,oldSelf=globalThis.self,oldLocation=globalThis.location
 globalThis.window={location:{href:'https://skin-health-test.invalid/'},URL:globalThis.URL};globalThis.self=globalThis;globalThis.location=globalThis.window.location
 try{
  for(const [options,expected] of [[{weights:[.5,0,0,0]},60],[{weights:[1,0,0,0]},90],[{skinned:false},null]]){
   const bytes=glb(options),before=Buffer.from(bytes)
   globalThis.fetch=async url=>{assert.equal(String(url),'https://skin-health-test.invalid/model.glb');return new Response(bytes)}
   const model=await loadModelAsset('https://skin-health-test.invalid/model.glb'),q=assessSkinHealth(model.userData.skinWeightAudit)
   assert.equal(q.score,expected);assert.deepEqual(bytes,before)
  }
 }finally{globalThis.fetch=oldFetch;globalThis.window=oldWindow;globalThis.self=oldSelf;globalThis.location=oldLocation}
})

function evaluation(score=.9,audit){return {appealScore:score,retentionProbability:.92,hasTexture:true,eligibilityDecision:'PASS',issues:[],issueTags:[],dimensions:[],materialEvidence:{level:'rich_effective'},materialResources:audit,autonomousReview:{status:'completed',observations:[{targetId:'whole-model',status:'completed',steps:[{frameId:'global-front',analysis:'seen quality acceptable'}]}]},policyDecision:{version:'v2',decision:'PASS',findings:[],rawScores:{appealScore:score,retentionProbability:.92,decisionConfidence:.9},context:{asset:{triangleCount:3000,textureCount:1,meshCount:1},geometry:{status:'ready',candidates:[],truncated:false}},assessment:{findingAssessments:[],coverageAssessments:[{targetId:'whole-model',state:'sufficient',observed:'external',reason:'seen'}],candidateAssessments:[],materialAssessment:{designSupported:true,reason:'old white-is-design assumption'},cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}},technicalErrors:[]}}}
test('final post-screening integration honors fresh override, original visual base and stored-record immutability',async()=>{
 const { applyPostScreening, applyVisualPostScreening, postScreeningReason }=await import('../src/postScreening.ts')
 for(const base of ['PASS','REVIEW','REJECT']) {
  const e=evaluation(base==='REVIEW'?.8:.9)
  if(base==='REJECT') e.materialResources={status:'ready',materialCount:0,textureCount:0,usableColorTextureCount:0,materials:[]}
  assert.equal(applyVisualPostScreening(e),base)
  const before=JSON.stringify(e),expected=base==='PASS'?'REVIEW':'REJECT'
  assert.equal(applyPostScreening(e,undefined,true,undefined,badAudit()),expected)
  assert.equal(applyPostScreening(e,undefined,true,undefined,badAudit()),expected)
  if(base!=='REJECT')assert.match(postScreeningReason(e,expected,undefined,true,undefined,badAudit()),/仅降一级/)
  e.skinWeightAudit=badAudit()
  assert.equal(applyPostScreening(e,undefined,true,undefined,goodAudit()),base)
  assert.equal(applyPostScreening(e,undefined,true,undefined,{...goodAudit(),status:'unavailable'}),base)
  delete e.skinWeightAudit;assert.equal(JSON.stringify(e),before)
 }
})
