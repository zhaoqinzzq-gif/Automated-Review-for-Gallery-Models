import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { deflateSync } from 'node:zlib'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {auditWeightMesh,summarizeSkinWeights,assessSkinQuality,applySkinDowngrade}=await import('../src/skinWeightAudit.ts')
const {activeSkinWeightPolicy,skinDecisionFor}=await import('../src/skinWeightPolicy.ts')
const {auditFbxSkinWeights}=await import('../src/fbxSkinAudit.ts')
const {loadModelAsset}=await import('../src/modelAssetLoader.ts')
const {AnimationMixer,Vector3}=await import('three')
const root=path.resolve('.verification/skin-review-20261028')
fs.mkdirSync(path.join(root,'fixtures'),{recursive:true})
const nativeFetch=globalThis.fetch
const loc='https://offline-test.invalid/'
globalThis.window={location:{href:loc},URL:globalThis.URL}
globalThis.self=globalThis
let modelBytes
let fetches=[]
globalThis.fetch=async url=>{fetches.push(String(url));assert.equal(String(url).split('?')[0],loc+'fixture.glb','No network or hidden dependency requests are allowed');return new Response(modelBytes,{headers:{'content-type':'model/gltf-binary','content-length':String(modelBytes.byteLength)}})}
function glb({weights=[1,0,0,0],joint=0,extra=false,normalized=false,sparse=false,animated=true,skinned=true}={}) {
 const chunks=[],bufferViews=[],accessors=[]
 let length=0
 const add=(array,type,componentType,normalize=false,sparseOnly=false)=>{
  while(length%4){chunks.push(Buffer.alloc(1));length++}
  const buf=Buffer.from(array.buffer,array.byteOffset,array.byteLength),view=bufferViews.length
  bufferViews.push({buffer:0,byteOffset:length,byteLength:buf.length});chunks.push(buf);length+=buf.length
  const size={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type]
  accessors.push({bufferView:view,componentType,count:array.length/size,type,...(normalize?{normalized:true}:{})})
  if(sparseOnly) {
   const indexView=bufferViews.length
   bufferViews.push({buffer:0,byteOffset:length,byteLength:3});chunks.push(Buffer.from([0,1,2]));length+=3
   const a=accessors.at(-1);delete a.bufferView;a.sparse={count:3,indices:{bufferView:indexView,componentType:5121},values:{bufferView:view}}
  }
  return accessors.length-1
 }
 const position=add(new Float32Array([0,0,0,1,0,0,0,1,0]),'VEC3',5126)
 accessors[position].min=[0,0,0];accessors[position].max=[1,1,0]
 const attributes={POSITION:position}
 if(skinned){attributes.JOINTS_0=add(new Uint16Array([joint,0,0,0,joint,0,0,0,joint,0,0,0]),'VEC4',5123);attributes.WEIGHTS_0=add(normalized?new Uint8Array([...weights,...weights,...weights]):new Float32Array([...weights,...weights,...weights]),'VEC4',normalized?5121:5126,normalized,sparse)}
 if(extra){attributes.JOINTS_1=add(new Uint16Array([1,0,0,0,1,0,0,0,1,0,0,0]),'VEC4',5123);attributes.WEIGHTS_1=add(new Float32Array([.5,0,0,0,.5,0,0,0,.5,0,0,0]),'VEC4',5126)}
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Root',children:[1,2,3]},{name:'Joint'},{name:'Surface',mesh:0,...(skinned?{skin:0}:{})},{name:'JointB'}],meshes:[{primitives:[{attributes}]}],...(skinned?{skins:[{joints:[1,3]}]}:{}),accessors,bufferViews,buffers:[]}
 if(animated){const times=add(new Float32Array([0,1]),'SCALAR',5126);accessors[times].min=[0];accessors[times].max=[1];const movement=add(new Float32Array([0,0,0,0,0,2]),'VEC3',5126);json.animations=[{name:'JointMove',samplers:[{input:times,output:movement,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:1,path:'translation'}}]}]}
 while(length%4){chunks.push(Buffer.alloc(1));length++}
 json.buffers=[{byteLength:length}]
 let text=Buffer.from(JSON.stringify(json));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)])
 const bin=Buffer.concat(chunks),head=Buffer.alloc(20);head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+text.length+bin.length,8);head.writeUInt32LE(text.length,12);head.writeUInt32LE(0x4e4f534a,16)
 const bh=Buffer.alloc(8);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4)
 return Buffer.concat([head,text,bh,bin])
}
function fbx(weights=[1,1,1],compressed=true,wide=false) {
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
 const prop=v=>{
  if(typeof v==='string'){const t=Buffer.from(v),b=Buffer.alloc(5);b.write('S');b.writeUInt32LE(t.length,1);return Buffer.concat([b,t])}
  if(typeof v==='number'){const b=Buffer.alloc(9);b.write('L');b.writeBigInt64LE(BigInt(v),1);return b}
  const {values,type}=v,size=type==='d'?8:4,raw=Buffer.alloc(values.length*size)
  values.forEach((x,i)=>type==='d'?raw.writeDoubleLE(x,i*size):raw.writeInt32LE(x,i*size))
  const payload=compressed?deflateSync(raw):raw,h=Buffer.alloc(13);h.write(type);h.writeUInt32LE(values.length,1);h.writeUInt32LE(compressed?1:0,5);h.writeUInt32LE(payload.length,9);return Buffer.concat([h,payload])
 }
 const nd=(name,properties=[],children=[])=>({name,properties,children})
 const a=(values,type='d')=>({values,type})
 const cluster=nd('Deformer',[30,'Cluster','Cluster'],[nd('Indexes',[a([0,1,2],'i')]),nd('Weights',[a(weights)]),nd('Transform',[a(identity)]),nd('TransformLink',[a(identity)])])
 const nodes=[nd('Objects',[],[nd('Geometry',[10,'Surface','Mesh'],[nd('Vertices',[a([0,0,0,1,0,0,0,1,0])]),nd('PolygonVertexIndex',[a([0,1,-3],'i')])]),nd('Deformer',[20,'Skin','Skin']),cluster,nd('Model',[40,'Joint','LimbNode']),nd('Model',[50,'Surface','Mesh'])]),nd('Connections',[],[nd('C',['OO',20,10]),nd('C',['OO',30,20]),nd('C',['OO',40,30]),nd('C',['OO',40,0]),nd('C',['OO',50,0]),nd('C',['OO',10,50])])]
 const header=wide?25:13
 const encode=(n,start)=>{
  const name=Buffer.from(n.name),properties=Buffer.concat(n.properties.map(prop)),h=Buffer.alloc(header)
  let cursor=start+header+name.length+properties.length;const children=[]
  for(const c of n.children){const b=encode(c,cursor);children.push(b);cursor+=b.length}
  if(n.children.length){children.push(Buffer.alloc(header));cursor+=header}
  if(wide){h.writeBigUInt64LE(BigInt(cursor));h.writeBigUInt64LE(BigInt(n.properties.length),8);h.writeBigUInt64LE(BigInt(properties.length),16)}else{h.writeUInt32LE(cursor);h.writeUInt32LE(n.properties.length,4);h.writeUInt32LE(properties.length,8)}
  h[header-1]=name.length;return Buffer.concat([h,name,properties,...children])
 }
 const h=Buffer.alloc(27);h.write('Kaydara FBX Binary  \0\x1a\0','binary');h.writeUInt32LE(wide?7500:7400,23)
 let cursor=27;const pieces=[h];for(const n of nodes){const b=encode(n,cursor);pieces.push(b);cursor+=b.length}pieces.push(Buffer.alloc(header));return Buffer.concat(pieces)
}
const audit=(weights,joints=2)=>summarizeSkinWeights('gltf_accessor',[auditWeightMesh({id:'a',source:'gltf_accessor',vertexCount:weights.length,jointCount:joints,influences:i=>weights[i]})])
test('all classification combinations only downgrade one level; repeated derivation uses original base',()=>{
 const good=assessSkinQuality(audit([[{joint:0,weight:1}]]),.9),bad=assessSkinQuality(audit([[{joint:0,weight:0}]]),.9)
 for(const base of ['PASS','REVIEW','REJECT'])assert.equal(applySkinDowngrade(base,good).decision,base)
 assert.equal(applySkinDowngrade('PASS',bad).decision,'REVIEW');assert.equal(applySkinDowngrade('REVIEW',bad).decision,'REJECT');assert.equal(applySkinDowngrade('REJECT',bad).decision,'REJECT')
 const first=applySkinDowngrade('PASS',bad);assert.deepEqual(applySkinDowngrade(first.baseDecision,bad),first)
})
test('production threshold is unconfigured; explicit test-only policy drives one-way admission',()=>{
 assert.equal(activeSkinWeightPolicy,undefined);const bad=audit([[{joint:0,weight:0}]]);assert.equal(skinDecisionFor('PASS',bad).decision,'PASS');const policy={metric:'numerical_validity',minimum:.9,confirmed:true};assert.equal(skinDecisionFor('PASS',bad,policy).decision,'REVIEW');assert.equal(skinDecisionFor('REVIEW',bad,policy).decision,'REJECT');assert.equal(skinDecisionFor('REJECT',bad,policy).decision,'REJECT');assert.throws(()=>skinDecisionFor('PASS',bad,{...policy,metric:'unknown'}));assert.throws(()=>skinDecisionFor('PASS',bad,{...policy,confirmed:false}))
})
test('threshold boundary is inclusive; no default and no invented quality for unreadable/nonapplicable',()=>{
 const a=audit([[{joint:0,weight:1}],[{joint:0,weight:1}],[{joint:0,weight:1}],[{joint:0,weight:0}]])
 assert.equal(a.numericalValidity,.75);assert.equal(assessSkinQuality(a,.75).quality,'good');assert.equal(assessSkinQuality(a,.7501).quality,'bad');assert.equal(assessSkinQuality(a).status,'not_configured')
 for(const x of [summarizeSkinWeights('unknown',[]),summarizeSkinWeights('unknown',[],'read failed')]){const q=assessSkinQuality(x,.9);assert.equal(q.quality,null);assert.equal(applySkinDowngrade('REVIEW',q).decision,'REVIEW')}
 assert.throws(()=>assessSkinQuality(a,2));assert.throws(()=>assessSkinQuality(a,NaN))
})
test('corrupt or stale saved audit cannot turn into a quality verdict',()=>{const good=audit([[{joint:0,weight:1}]]);for(const fields of [{numericalValidity:NaN},{numericalValidity:Infinity},{numericalValidity:.5},{vertexCount:0},{invalidVertices:-1},{version:'legacy'}])assert.equal(assessSkinQuality({...good,...fields},.9).quality,null)})
test('negative/nonfinite/out-of-range/zero weights are recorded without mutating source; zero-weight padding ignored',()=>{
 const values=[[{joint:0,weight:-.1},{joint:1,weight:1.1}],[{joint:0,weight:NaN}],[{joint:9,weight:1}],[{joint:0,weight:0}],[{joint:0,weight:1},{joint:99,weight:0}]]
 const before=structuredClone(values),r=audit(values);assert.deepEqual(values,before);assert.equal(r.invalidVertices,4);assert.equal(r.numericalValidity,.2)
})
test('same joint listed twice with nonzero weights is invalid even when sum is one',()=>{const r=audit([[{joint:0,weight:.5},{joint:0,weight:.5}]]);assert.equal(r.invalidVertices,1);assert.equal(r.meshes[0].issues.duplicate_joint,1)})
test('more than four valid influences is a compatibility observation, not inherently bad',()=>{
 const r=audit([Array.from({length:5},(_,joint)=>({joint,weight:.2}))],5);assert.equal(r.invalidVertices,0);assert.equal(r.meshes[0].moreThanFourInfluenceVertices,1)
})
test('binary FBX 7400/7500, compressed/uncompressed clusters, no geometry loading or AI',()=>{
 for(const wide of [false,true])for(const zipped of [false,true]){
  const b=fbx([1,0,.5],zipped,wide),copy=Buffer.from(b),r=auditFbxSkinWeights(b)
  assert.equal(r.status,'ready');assert.equal(r.vertexCount,3);assert.equal(r.invalidVertices,2);assert.equal(r.numericalValidity,1/3);assert.deepEqual(b,copy)
 }
 fs.writeFileSync(path.join(root,'fixtures','raw-cluster-test.fbx'),fbx([1,0,.5]))
})
test('actual FBXLoader preserves joints and the raw audit before zero-weight normalization',async()=>{
 modelBytes=fbx([1,0,.5]);const before=Buffer.from(modelBytes)
 const asset=await loadModelAsset(loc+'fixture.glb')
 assert.equal(asset.userData.rig.skinnedMeshCount,1);assert.equal(asset.userData.rig.boneCount,1)
 assert.equal(asset.userData.skinWeightAudit.invalidVertices,2)
 let mesh;asset.traverse(o=>{if(o.isSkinnedMesh)mesh=o});assert(mesh)
 assert.equal(mesh.geometry.attributes.skinWeight.getX(1),1,'Viewer fallback must not erase the raw diagnostic')
 assert.deepEqual(modelBytes,before)
})
test('unsupported ASCII audit and truncated binary are not silently good/bad',()=>{
 assert.equal(auditFbxSkinWeights(Buffer.from('; FBX 7.4.0 project file\nFBXHeaderExtension: {')).status,'unavailable')
 assert.equal(auditFbxSkinWeights(fbx().subarray(0,90)).status,'unavailable')
})
test('corrupted compressed FBX arrays cannot pass solely from declared length',()=>{
 const bytes=fbx(),copy=Buffer.from(bytes)
 // Flip one zlib checksum byte in the first Weights array without touching node bounds.
 const name=Buffer.from('Weights'),at=copy.indexOf(name);assert(at>0)
 const property=at+name.length;const stored=copy.readUInt32LE(property+9);const end=property+13+stored
 copy[end-1]^=1
 const r=auditFbxSkinWeights(copy);assert.equal(r.status,'unavailable');assert.match(r.error,/校验/)
})
test('actual GLB loader retains rig and clips, Mixer changes skinned vertices, yaw wrapper does not discard animation',async()=>{
 modelBytes=glb();fs.writeFileSync(path.join(root,'fixtures','animated-skin.glb'),modelBytes)
 const asset=await loadModelAsset(loc+'fixture.glb?frontYaw=90');assert.equal(asset.animations.length,1);assert.equal(asset.userData.rig.skinnedMeshCount,1);assert.equal(asset.userData.rig.animationCount,1);assert.equal(asset.userData.skinWeightAudit.numericalValidity,1)
 let mesh;asset.traverse(o=>{if(o.isSkinnedMesh)mesh=o});assert(mesh);asset.updateMatrixWorld(true);mesh.skeleton.update();const before=mesh.getVertexPosition(0,new Vector3())
 const mixer=new AnimationMixer(asset);mixer.clipAction(asset.animations[0]).play();mixer.setTime(.5);asset.updateMatrixWorld(true);mesh.skeleton.update();const after=mesh.getVertexPosition(0,new Vector3());assert(after.distanceTo(before)>.5)
 assert.equal(asset.rotation.y,-Math.PI/2)
})
test('GLB audit sees original zero/nonunit weights before GLTFLoader repairs them',async()=>{
 for(const weights of [[0,0,0,0],[.5,0,0,0],[-.5,1.5,0,0]]){
  modelBytes=glb({weights});const asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.invalidVertices,3)
 }
})
test('normalized integer and sparse weights supported; extra influence sets not silently dropped by audit',async()=>{
 modelBytes=glb({weights:[255,0,0,0],normalized:true});let asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.numericalValidity,1)
 modelBytes=glb({sparse:true});asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.numericalValidity,1)
 modelBytes=glb({weights:[.5,0,0,0],extra:true});asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.numericalValidity,1);assert.equal(asset.userData.skinWeightAudit.meshes[0].maxInfluences,2);assert.equal(asset.userData.skinWeightAudit.meshes[0].extraInfluenceSetVertices,3)
})
test('wrong declared joint type or unnormalized integer storage cannot masquerade as valid skin',async()=>{
 for(const change of [j=>{j.accessors[j.meshes[0].primitives[0].attributes.JOINTS_0].normalized=true},j=>{j.accessors[j.meshes[0].primitives[0].attributes.WEIGHTS_0].normalized=false}]){
  const b=glb({weights:[255,0,0,0],normalized:true});const n=b.readUInt32LE(12),j=JSON.parse(b.toString('utf8',20,20+n));change(j)
  const json=Buffer.from(JSON.stringify(j));const padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const rest=b.subarray(20+n),h=Buffer.from(b.subarray(0,20));h.writeUInt32LE(20+padded.length+rest.length,8);h.writeUInt32LE(padded.length,12);modelBytes=Buffer.concat([h,padded,rest]);const m=await loadModelAsset(loc+'fixture.glb');assert.equal(m.userData.skinWeightAudit.invalidVertices,3)
 }
})
test('static or rigidly animated mesh is not a failed skin; invalid positive joint fails source audit',async()=>{
 modelBytes=glb({skinned:false});let asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.status,'not_applicable');assert.equal(asset.animations.length,1)
 modelBytes=glb({joint:22});asset=await loadModelAsset(loc+'fixture.glb');assert.equal(asset.userData.skinWeightAudit.invalidVertices,3)
})
process.on('exit',()=>{globalThis.fetch=nativeFetch;fs.writeFileSync(path.join(root,'source-audit-test-summary.json'),JSON.stringify({fixtureFetches:fetches.length,realNetworkRequests:0,aiRequests:0,webglExecuted:false,thresholdForTestsOnly:.9,productionThreshold:null,files:['fixtures/animated-skin.glb','fixtures/raw-cluster-test.fbx']},null,2))})
