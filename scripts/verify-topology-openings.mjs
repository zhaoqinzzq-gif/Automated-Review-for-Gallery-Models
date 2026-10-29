import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
import {Group,Mesh,BoxGeometry,PlaneGeometry,RingGeometry,TorusGeometry,MeshBasicMaterial,Vector3,Ray} from 'three'
const {runGeometryPrecheck}=await import('../src/geometryPrecheck.ts')
const {boundaryInspectionCamera}=await import('../src/boundaryInspectionCamera.ts')
const {buildSurfaceIndex}=await import('../src/localViewPlanner.ts')
const setup=g=>{const root=new Group();root.add(new Mesh(g,new MeshBasicMaterial()));return root}
function openBox(){const g=new BoxGeometry(1,1,1);g.setIndex(Array.from(g.index.array).slice(6));return g}

test('closed components and a watertight torus never generate holes from silhouette gaps',()=>{
 const torus=runGeometryPrecheck(setup(new TorusGeometry(1,.25,12,36)));assert.equal(torus.candidates.length,0);assert.equal(torus.boundaryStats.openEdges,0)
 const root=setup(new BoxGeometry());const other=new Mesh(new BoxGeometry(),new MeshBasicMaterial());other.position.x=3;root.add(other);assert.equal(runGeometryPrecheck(root).candidates.length,0)
})
test('actual open boundary detected once, with coordinates, no front/back copies',()=>{
 const r=runGeometryPrecheck(setup(openBox()));assert.equal(r.method,'topology_boundary');assert.equal(r.candidates.length,1);assert.equal(r.detectedCandidateCount,1);assert.equal(r.boundaryStats.openEdges,4);const c=r.candidates[0];assert(c.center&&c.radius>0&&c.boundaryPoints.length>=4);assert.equal(c.source,'topology_boundary');assert(!c.shareOfFilledSilhouette);assert.equal(r.checkedViews.length,0)
})
test('UV/normal-seam duplicated vertices do not open a closed box',()=>{
 const r=runGeometryPrecheck(setup(new BoxGeometry().toNonIndexed()));assert.equal(r.boundaryStats.openEdges,0);assert.equal(r.candidates.length,0)
})
test('single planar sheet outer rim is ignored, rotated planes included; ring retains internal boundary',()=>{
 const sheet=setup(new PlaneGeometry(2,2));sheet.children[0].rotation.set(.4,.6,.7);const r=runGeometryPrecheck(sheet);assert.equal(r.candidates.length,0);assert.equal(r.ignoredSheetRims,1)
 const ring=runGeometryPrecheck(setup(new RingGeometry(.4,1,32)));assert.equal(ring.candidates.length,1);assert.equal(ring.ignoredSheetRims,1)
})
test('small boundary suppressed relative to whole asset; high aspect cracks not treated as large area',()=>{
 const root=setup(new BoxGeometry(10,10,10));const tiny=new Mesh(openBox(),new MeshBasicMaterial());tiny.scale.setScalar(.01);tiny.position.x=6;root.add(tiny);const r=runGeometryPrecheck(root);assert.equal(r.candidates.length,0);assert(r.ignoredSmallBoundaries>0)
})
test('a missing volume cap is not suppressed as a sheet, and scale does not change selection',()=>{
 for(const scale of [.01,1,100]){const root=setup(openBox());root.scale.setScalar(scale);const r=runGeometryPrecheck(root);assert.equal(r.candidates.length,1);assert.equal(r.ignoredSheetRims,0)}
})
test('at most two spatial candidates and explicit omissions, never auto-rejection',()=>{
 const root=new Group();for(let i=0;i<4;i++){const m=new Mesh(openBox(),new MeshBasicMaterial());m.position.x=i*2;root.add(m)}const r=runGeometryPrecheck(root);assert.equal(r.candidates.length,2);assert.equal(r.detectedCandidateCount,4);assert(r.truncated);assert(!('decision'in r))
})
test('coordinates match centered renderer space and source transforms/vertices remain unchanged',()=>{
 const root=setup(openBox());root.position.set(2,3,4);root.children[0].rotation.set(.2,.4,.8);const before=Array.from(root.children[0].geometry.attributes.position.array);const pos=root.position.clone();const r=runGeometryPrecheck(root);assert(root.position.equals(pos));assert.deepEqual(Array.from(root.children[0].geometry.attributes.position.array),before);assert(r.candidates[0].center.every(v=>Math.abs(v)<2))
})
test('local rim camera sees real boundary and does not need a ray hit in the empty center',async()=>{
 const root=setup(openBox()),r=runGeometryPrecheck(root),index=await buildSurfaceIndex(root);const c=boundaryInspectionCamera(index,r.candidates[0],Math.sqrt(3)/2);assert(c);assert(c.visibleFraction>=.5);assert(c.camera.position.distanceTo(new Vector3())>1);assert.equal(c.candidateCount,12);const hit=index.firstHit(new Ray(c.camera.position,new Vector3(...r.candidates[0].center).sub(c.camera.position).normalize()));assert(!hit||hit.point.distanceTo(new Vector3(...r.candidates[0].center))>.1)
})
