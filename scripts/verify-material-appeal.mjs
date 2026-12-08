import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {auditGltfResources,auditMaterialBytes,materialAdmission}=await import('../src/materialResourceAudit.ts')
const {auditLoadedMaterialResources}=await import('../src/materialResourceLoaded.ts')
const {appealAdmission}=await import('../src/admissionPolicy.ts')
const {classifyAsIs}=await import('../src/asIsClassification.ts')
const {applyPostScreening,postScreeningReason}=await import('../src/postScreening.ts')
const {inspectMaterialFile}=await import('../materialResourceFiles.ts')
const {Mesh,Group,PlaneGeometry,MeshStandardMaterial,Texture}=await import('three')
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6OoIAAAAASUVORK5CYII=','base64')
const uri='data:image/png;base64,'+image.toString('base64')
const make=()=>({asset:{version:'2.0'},accessors:[{count:3},{count:3},{count:3}],meshes:[{primitives:[{attributes:{POSITION:0}}]}]})
const primitive=j=>j.meshes[0].primitives[0]
const textured=()=>{const j=make();j.materials=[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}];j.images=[{uri}];j.textures=[{source:0}];Object.assign(primitive(j),{material:0});primitive(j).attributes.TEXCOORD_0=1;return j}
function evaluation(score=.9,audit){return {appealScore:score,retentionProbability:.92,hasTexture:true,eligibilityDecision:'PASS',issues:[],issueTags:[],dimensions:[],materialEvidence:{level:'rich_effective'},materialResources:audit,autonomousReview:{status:'completed',observations:[{targetId:'whole-model',status:'completed',steps:[{frameId:'global-front',analysis:'seen quality acceptable'}]}]},policyDecision:{version:'v2',decision:'PASS',findings:[],rawScores:{appealScore:score,retentionProbability:.92,decisionConfidence:.9},context:{asset:{triangleCount:3000,textureCount:1,meshCount:1},geometry:{status:'ready',candidates:[],truncated:false}},assessment:{findingAssessments:[],coverageAssessments:[{targetId:'whole-model',state:'sufficient',observed:'external',reason:'seen'}],candidateAssessments:[],materialAssessment:{designSupported:true,reason:'old white-is-design assumption'},cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}},technicalErrors:[]}}}

test('appeal below .70 rejects; .70 to below .90 reviews; .90 passes; invalid values never trigger floor',()=>{
 for(const n of [0,.5,.699999999]){const e=evaluation(n),before=JSON.stringify(e);assert.equal(classifyAsIs(e).decision,'REJECT');assert(classifyAsIs(e).reasonCodes.includes('appeal_below_reject_threshold'));assert.equal(applyPostScreening(e),'REJECT');assert.match(postScreeningReason(e,'REJECT'),/最低准入线/);assert.equal(JSON.stringify(e),before)}
 for(const n of [.7,.700000001,.86,.87,.88,.89,.8999,.899999999])assert.equal(classifyAsIs(evaluation(n)).decision,'REVIEW')
 for(const n of [.9,.900001,.91,1])assert.equal(classifyAsIs(evaluation(n)).decision,'PASS')
 for(const n of [undefined,NaN,Infinity,-1,1.1,'0.95']){const e=evaluation();e.appealScore=n;assert.equal(classifyAsIs(e).decision,'REVIEW');assert(!appealAdmission(n).eligible);assert(!appealAdmission(n).rejected)}
})
test('resource rejection wins over appeal threshold and does not need an AI finding ID',()=>{
 const audit=auditGltfResources(make());for(const score of [.8,.87,.88,.99]){const e=evaluation(score,audit),c=classifyAsIs(e);assert.equal(c.decision,'REJECT');assert(c.reasonCodes.includes('bare_default_surface'));assert.equal(c.supportingFindingIds.length,0);assert.equal(applyPostScreening(e),'REJECT')}
})
test('manifest resource override reaches classifier and reason without rewriting old report',()=>{
 const e=evaluation(.95),before=JSON.stringify(e),audit=auditGltfResources(make());assert.equal(classifyAsIs(e,audit).decision,'REJECT');assert.equal(applyPostScreening(e,'',true,audit),'REJECT');assert.match(postScreeningReason(e,'REJECT','',true,audit),/默认白模/);assert.equal(JSON.stringify(e),before)
})
test('images in file but unbound are not treated as usable textures',()=>{
 const j=make();j.images=[{uri}];j.textures=[{source:0}];const a=auditGltfResources(j);assert.equal(a.unboundTextureCount,1);assert.equal(a.colorTextureCount,0);assert.equal(materialAdmission(a).action,'reject')
})
test('authored solid white or colored material is allowed without images',()=>{
 for(const factor of [[1,1,1,1],[.2,.4,.6,1]]){const j=make();j.materials=[{pbrMetallicRoughness:{baseColorFactor:factor}}];primitive(j).material=0;const a=auditGltfResources(j);assert.equal(a.explicitColorSurfaces,1);assert.equal(materialAdmission(a).action,'allow');assert.equal(classifyAsIs(evaluation(.92,a)).decision,'PASS')}
})
test('valid vertex color can express color without material or texture',()=>{
 const j=make();primitive(j).attributes.COLOR_0=2;const a=auditGltfResources(j);assert.equal(a.vertexColorSurfaces,1);assert.equal(materialAdmission(a).action,'allow')
})
test('normal-only texture is auxiliary, not proof of base-color expression',()=>{
 const j=make();j.materials=[{normalTexture:{index:0}}];j.images=[{uri}];j.textures=[{source:0}];primitive(j).material=0;primitive(j).attributes.TEXCOORD_0=1;const a=auditGltfResources(j);assert.equal(a.auxiliaryTextureCount,1);assert.equal(a.colorTextureCount,0);assert.equal(materialAdmission(a).action,'review')
})
test('bound base color with image and correct UV passes resource gate; image presence not aesthetic proof',()=>{
 const a=auditGltfResources(textured());assert.equal(a.colorTextureCount,1);assert.equal(a.texturedSurfaces,1);assert.equal(materialAdmission(a).action,'allow');assert.equal(classifyAsIs(evaluation(.9,a)).decision,'PASS')
})
test('declared-but-missing images, invalid buffer views and required UV loss are real defects',()=>{
 const j=textured();j.images=[];assert.equal(materialAdmission(auditGltfResources(j)).action,'reject')
 const uv=textured();delete primitive(uv).attributes.TEXCOORD_0;assert.equal(auditGltfResources(uv).missingUvSurfaces,1)
 const buffer=textured();buffer.images=[{bufferView:0}];buffer.bufferViews=[{buffer:0,byteLength:5000,byteOffset:0}];assert.equal(materialAdmission(auditGltfResources(buffer,new Uint8Array(12))).action,'reject')
})
test('texture transform texCoord is checked and unreferenced mesh does not create false rejection',()=>{
 const j=textured();j.materials[0].pbrMetallicRoughness.baseColorTexture.extensions={KHR_texture_transform:{texCoord:1}};assert.equal(auditGltfResources(j).missingUvSurfaces,1);primitive(j).attributes.TEXCOORD_1=2;assert.equal(auditGltfResources(j).missingUvSurfaces,0)
 j.scenes=[{nodes:[0]}];j.nodes=[{mesh:0}];j.meshes.push({primitives:[{attributes:{POSITION:0}}]});assert.equal(auditGltfResources(j).surfaceCount,1)
})
test('runtime detects actual image load failure and never accepts loader-created fallback white as authored',()=>{
 const a=auditGltfResources(textured()),map=new Texture();const root=new Group();root.add(new Mesh(new PlaneGeometry(),new MeshStandardMaterial({map})));assert.equal(materialAdmission(auditLoadedMaterialResources(root,a).audit).action,'reject');map.image={width:1,height:1};assert.equal(materialAdmission(auditLoadedMaterialResources(root,a).audit).action,'allow')
 const bare=new Group();bare.add(new Mesh(new PlaneGeometry(),new MeshStandardMaterial({color:'white'})));assert.equal(materialAdmission(auditLoadedMaterialResources(bare,auditGltfResources(make())).audit).action,'reject')
})
test('unsupported formats stay unknown, and old zero-texture claims need authored proof',()=>{
 const a=auditMaterialBytes(new TextEncoder().encode('not a known format'));assert.equal(a.status,'unavailable');assert.equal(materialAdmission(a).action,'review');assert.equal(materialAdmission(undefined,0).action,'review')
})
test('external reference sandbox; newly restored texture invalidates no-model-change negative result',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'material-file-test-')),file=path.join(root,'model.gltf'),j=textured();j.images[0].uri='color.png';fs.writeFileSync(file,JSON.stringify(j));assert.equal(inspectMaterialFile(file).brokenColorSurfaces,1);fs.writeFileSync(path.join(root,'color.png'),image);assert.equal(inspectMaterialFile(file).brokenColorSurfaces,0);j.images[0].uri='../outside.png';fs.writeFileSync(file,JSON.stringify(j));assert.equal(inspectMaterialFile(file).brokenColorSurfaces,1);j.images[0].uri='https://example.com/color.png';fs.writeFileSync(file,JSON.stringify(j));assert.equal(inspectMaterialFile(file).brokenColorSurfaces,1)
})
test('legacy classifier also enforces inclusive appeal boundary',()=>{
 const e=evaluation(.899999);delete e.policyDecision;e.dimensions=['shape','surface','material','multiview'].map(key=>({key,value:.95}));assert.equal(applyPostScreening(e,'',true),'REVIEW');e.appealScore=.9;assert.equal(applyPostScreening(e,'',true),'PASS')
})

test('missing auxiliary image is an explicit resource issue, not a base-color texture',()=>{
 const j=textured();j.materials[0].normalTexture={index:1};j.textures.push({source:42});const a=auditGltfResources(j);assert.equal(a.brokenAuxiliaryTextures,1);assert.equal(materialAdmission(a).action,'review');assert.equal(a.brokenColorSurfaces,0)
})
test('GLB raw parser validates embedded data and rejects out-of-bounds chunks',()=>{
 const j=textured();j.images=[{bufferView:0}];j.bufferViews=[{buffer:0,byteOffset:0,byteLength:image.length}];j.buffers=[{byteLength:image.length}];const raw=Buffer.from(JSON.stringify(j));const padded=Buffer.alloc(Math.ceil(raw.length/4)*4,0x20);raw.copy(padded);const bin=Buffer.alloc(Math.ceil(image.length/4)*4);image.copy(bin);const glb=Buffer.alloc(28+padded.length+bin.length);glb.write('glTF');glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);glb.writeUInt32LE(padded.length,12);glb.writeUInt32LE(0x4e4f534a,16);padded.copy(glb,20);const b=20+padded.length;glb.writeUInt32LE(bin.length,b);glb.writeUInt32LE(0x004e4942,b+4);bin.copy(glb,b+8);assert.equal(materialAdmission(auditMaterialBytes(glb)).action,'allow');glb.writeUInt32LE(glb.length*2,12);assert.equal(auditMaterialBytes(glb).status,'unavailable')
})

test('score floor does not manufacture evidence when assessment or observations are absent',()=>{
 const a=evaluation(.2);delete a.policyDecision.assessment;assert.equal(classifyAsIs(a).decision,'REVIEW');
 const b=evaluation(.2);b.autonomousReview.observations=[];assert.equal(classifyAsIs(b).decision,'REVIEW');
 const c=evaluation(.2);c.eligibilityDecision='INVALID';assert.equal(classifyAsIs(c).decision,'REVIEW');
})
test('legacy classification uses the same strict floor and reason without mutation',()=>{
 for(const score of [.699999999,.7,.9]){const e=evaluation(score);delete e.policyDecision;e.dimensions=['shape','surface','material','multiview'].map(key=>({key,value:.95}));const before=JSON.stringify(e);assert.equal(applyPostScreening(e),score<.7?'REJECT':score<.9?'REVIEW':'PASS');if(score<.7)assert.match(postScreeningReason(e,'REJECT'),/最低准入线/);assert.equal(JSON.stringify(e),before)}
})
