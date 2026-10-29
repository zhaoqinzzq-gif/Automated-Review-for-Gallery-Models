import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import crypto from 'node:crypto'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {TextureLoader,Texture,AnimationMixer,Vector3}=await import('three')
const {loadModelAsset}=await import('../src/modelAssetLoader.ts')
const {surfaceSnapshot}=await import('../src/surfaceSnapshot.ts')
const {assessSkinQuality}=await import('../src/skinWeightAudit.ts')
const dir=path.resolve('.verification/skin-review-20261028')
const files=fs.readdirSync(dir).filter(f=>/^real-(rig|animated)-.*\.bin$/.test(f))
assert(files.length>0,'Need actual downloaded assets')
const oldFetch=globalThis.fetch,oldTextureLoad=TextureLoader.prototype.load
let skippedTextureImages=0
// Data-only harness. Texture pixels and WebGL rendering are deliberately not tested.
TextureLoader.prototype.load=function(url,onLoad){skippedTextureImages++;const t=new Texture();onLoad?.(t);return t}
globalThis.window={location:{href:'https://offline-rig-test.invalid/'},URL:globalThis.URL};globalThis.self=globalThis
const report=[]
try {
 for(const file of files) {
  const bytes=fs.readFileSync(path.join(dir,file)),before=crypto.createHash('sha256').update(bytes).digest('hex')
  globalThis.fetch=async url=>{assert.equal(String(url),'https://offline-rig-test.invalid/'+file,'No external request permitted');return new Response(bytes)}
  const begin=performance.now(),model=await loadModelAsset('https://offline-rig-test.invalid/'+file),rig=model.userData.rig,audit=model.userData.skinWeightAudit
  assert(rig.skinnedMeshCount>0&&rig.boneCount>0);assert.equal(audit.status,'ready');assert(audit.vertexCount>0)
  const skins=[];model.traverse(o=>{if(o.isSkinnedMesh)skins.push(o)})
  model.updateMatrixWorld(true);for(const m of skins)m.skeleton.update()
  for(const m of skins){const posed=surfaceSnapshot(m);assert(posed.attributes.position.count>0);posed.dispose()}
  const motion=[]
  for(const clip of model.animations.slice(0,3)) {
   const mixer=new AnimationMixer(model);mixer.clipAction(clip).play();mixer.setTime(0);model.updateMatrixWorld(true);for(const m of skins)m.skeleton.update()
   const points=skins.map(m=>Array.from({length:Math.min(24,m.geometry.attributes.position.count)},(_,i)=>{const vertex=Math.floor(i*m.geometry.attributes.position.count/Math.min(24,m.geometry.attributes.position.count));return{vertex,point:m.getVertexPosition(vertex,new Vector3())}}))
   const targetNames=clip.tracks.map(t=>t.name.split('.')[0]);const targetObjects=targetNames.map(n=>model.getObjectByName(n)).filter(Boolean);assert.equal(targetObjects.length,targetNames.length,'Every clip target must bind')
   const transforms=targetObjects.map(o=>({position:o.position.clone(),quaternion:o.quaternion.clone(),scale:o.scale.clone()}))
   let displacement=0, transformChange=0
   for(const t of [.17,.38,.61]){mixer.setTime(clip.duration*t);model.updateMatrixWorld(true);for(const m of skins)m.skeleton.update();targetObjects.forEach((o,i)=>{transformChange=Math.max(transformChange,o.position.distanceTo(transforms[i].position),o.quaternion.angleTo(transforms[i].quaternion),o.scale.distanceTo(transforms[i].scale))});skins.forEach((m,mi)=>points[mi].forEach(p=>{displacement=Math.max(displacement,m.getVertexPosition(p.vertex,new Vector3()).distanceTo(p.point))}))}
   motion.push({name:clip.name,duration:clip.duration,maxSampledVertexDisplacement:displacement,maxTargetTransformChange:transformChange,targetNames});mixer.stopAllAction();mixer.uncacheRoot(model)
  }
  if(model.animations.length)assert(motion.some(m=>m.maxTargetTransformChange>1e-6),'Saved clip must actually bind and change its target, not merely exist')
  // A socket/rigid prop clip need not change sampled body skin vertices. Record that limit, do not call it natural skin motion.
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex'),before)
  report.push({file,bytes:bytes.length,sourceSha256:before,rig,audit,thresholdAssessment:assessSkinQuality(audit),motion,dataOnlySeconds:(performance.now()-begin)/1000,sourceUnchanged:true})
 }
}finally{globalThis.fetch=oldFetch;TextureLoader.prototype.load=oldTextureLoad}
fs.writeFileSync(path.join(dir,'real-rig-audit.json'),JSON.stringify({tests:report,skippedTextureImages,realNetworkRequests:0,realAiRequests:0,webglRendered:false,limitation:'Actual source bytes + actual Three loaders and CPU skinning; no GPU/pixel/browser acceptance test.'},null,2))
console.log(report.map(r=>({file:r.file,bones:r.rig.boneCount,skins:r.rig.skinnedMeshCount,animations:r.rig.animationCount,vertices:r.audit.vertexCount,numericalValidity:r.audit.numericalValidity,classification:r.thresholdAssessment.status,motion:r.motion,seconds:r.dataOnlySeconds})))
