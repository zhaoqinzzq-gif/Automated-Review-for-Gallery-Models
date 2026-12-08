import assert from 'node:assert/strict'
import { Box3, Vector3, PerspectiveCamera, Group, Mesh, PlaneGeometry, MeshBasicMaterial, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Plane, Triangle, Bone, Skeleton, SkinnedMesh, InstancedMesh, Matrix4 } from 'three'
import { fitEvidenceClipping } from '../src/evidenceCameraClipping.ts'
const checks=[]
for(const scale of [1e-7,1,100,1e6]){
 const box=new Box3(new Vector3(-1,-2,-.5).multiplyScalar(scale),new Vector3(1,2,.5).multiplyScalar(scale))
 for(const offset of [false,true]){
  const camera=new PerspectiveCamera(32,720/460,.001,Math.max(100,scale*100));camera.position.set(scale*2,scale,scale*8);camera.lookAt(0,0,0);camera.updateMatrixWorld(true)
  if(offset)camera.setViewOffset(720,460,356.256,280.968,96.768,71.484)
  const optics=JSON.stringify({position:camera.position,quaternion:camera.quaternion,fov:camera.fov,aspect:camera.aspect,view:camera.view})
  const points=[];for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])points.push(new Vector3(x,y,z))
  const before=points.map(v=>v.clone().project(camera))
  const result=fitEvidenceClipping(camera,box)
  assert.equal(result.strategy,'bounds');assert(camera.near>0&&camera.far>camera.near)
  assert(camera.near<result.minDepth);assert(camera.far>result.maxDepth)
  assert.equal(optics,JSON.stringify({position:camera.position,quaternion:camera.quaternion,fov:camera.fov,aspect:camera.aspect,view:camera.view}))
  points.forEach((v,i)=>{const after=v.project(camera);assert(Math.abs(after.x-before[i].x)<1e-10);assert(Math.abs(after.y-before[i].y)<1e-10);assert(after.z>-1&&after.z<1)})
 }
}
checks.push('all model corners remain visible in depth across 13 orders of scale, with unchanged pixel framing and crop')
const box=new Box3(new Vector3(-1,-1,-1),new Vector3(1,1,1)),inside=new PerspectiveCamera(32,1,.001,100)
assert.throws(()=>fitEvidenceClipping(inside,box),/真实网格/)
checks.push('inside-bound cameras cannot silently produce micro-near-plane evidence without actual geometry')
assert.throws(()=>fitEvidenceClipping(inside,new Box3()),/范围无效/)
const away=new PerspectiveCamera();away.position.z=10;away.lookAt(0,0,20);assert.throws(()=>fitEvidenceClipping(away,box),/前方/)
checks.push('invalid bounds and cameras looking away fail rather than silently generating blank evidence')
// Empty space inside an AABB must be measured against real surfaces, in any units.
for(const scale of [1e-7,1,100,1e6])for(const crop of [false,true]){
 const root=new Group(),front=new Mesh(new PlaneGeometry(20,20),new MeshBasicMaterial()),back=new Mesh(new PlaneGeometry(20,20),new MeshBasicMaterial())
 front.position.z=-4;back.position.z=3;root.add(front,back);root.scale.setScalar(scale);root.updateMatrixWorld(true)
 const camera=new PerspectiveCamera(32,720/460,scale*1e-7,scale*100)
 if(crop)camera.setViewOffset(720,460,490,100,150,120)
 const points=[new Vector3(-2,-2,-4),new Vector3(2,2,-4),new Vector3(0,0,-4)].map(p=>p.multiplyScalar(scale))
 const before=points.map(p=>p.clone().project(camera))
 const optics=JSON.stringify({p:camera.position,q:camera.quaternion,fov:camera.fov,aspect:camera.aspect,view:camera.view})
 const fit=fitEvidenceClipping(camera,new Box3().setFromObject(root),root)
 assert.equal(fit.strategy,'surface-distance');assert(Math.abs(fit.surfaceDistance/scale-3)<1e-8);assert.equal(fit.trianglesChecked,4)
 assert(camera.near>scale*.1&&camera.near<scale*3);assert.equal(optics,JSON.stringify({p:camera.position,q:camera.quaternion,fov:camera.fov,aspect:camera.aspect,view:camera.view}))
 points.forEach((p,i)=>{const v=p.project(camera);assert(Math.abs(v.x-before[i].x)<1e-8);assert(Math.abs(v.y-before[i].y)<1e-8);assert(v.z>-1&&v.z<1)})
 const repeated=fitEvidenceClipping(camera,new Box3().setFromObject(root),root);assert(Math.abs(repeated.near/fit.near-1)<1e-8)
 camera.position.set(0,0,3*scale);camera.updateMatrixWorld(true)
 assert.throws(()=>fitEvidenceClipping(camera,new Box3().setFromObject(root),root),/接触模型表面/)
}
checks.push('surface distance preserves framing and visible depth over 13 orders of scale, including off-axis crop and repeated capture')
// Independent plane-distance reference with a nonuniform/sheared world transform.
{
 const root=new Group();root.scale.set(2,.7,1.4)
 const planes=[]
 for(const z of [-4,3]){
  const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute([-20,-20,z,20,-20,z,0,20,z],3))
  const mesh=new Mesh(geometry,new MeshBasicMaterial());mesh.rotation.y=.4;root.add(mesh);planes.push(mesh)
 }
 root.updateMatrixWorld(true)
 const reference=Math.min(...planes.map(mesh=>{
  const v=[0,1,2].map(i=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld)),p=new Plane().setFromCoplanarPoints(...v),point=p.projectPoint(new Vector3(),new Vector3())
  assert(new Triangle(...v).containsPoint(point));return Math.abs(p.distanceToPoint(new Vector3()))
 }))
 const camera=new PerspectiveCamera(32,1,.000001,100),fit=fitEvidenceClipping(camera,new Box3().setFromObject(root),root)
 assert.equal(fit.strategy,'surface-distance');assert(Math.abs(fit.surfaceDistance-reference)<1e-10)
}
checks.push('nonuniform scale and shear use true world-space surface distance')
// Morph targets and bones must be included, not just the original vertex buffer.
for(const mode of ['morph','skin']){
 const geometry=new PlaneGeometry(20,20),root=new Group()
 let moving
 if(mode==='morph'){
  geometry.morphAttributes.position=[new Float32BufferAttribute(Array.from(geometry.attributes.position.array,(v,i)=>i%3===2?v+2:v),3)]
  moving=new Mesh(geometry,new MeshBasicMaterial());moving.morphTargetInfluences[0]=1
 }else{
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(new Uint16Array(geometry.attributes.position.count*4),4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(Array.from({length:geometry.attributes.position.count*4},(_,i)=>i%4===0?1:0),4))
  moving=new SkinnedMesh(geometry,new MeshBasicMaterial());const bone=new Bone();moving.add(bone);moving.bind(new Skeleton([bone]));bone.position.z=2
 }
 moving.position.z=-4;const back=new Mesh(new PlaneGeometry(20,20),new MeshBasicMaterial());back.position.z=5;root.add(moving,back);root.updateMatrixWorld(true)
 if(mode==='skin'){moving.skeleton.update();moving.computeBoundingBox()}
 const fit=fitEvidenceClipping(new PerspectiveCamera(32,1,.000001,100),new Box3().setFromObject(root),root)
 assert.equal(fit.strategy,'surface-distance');assert(Math.abs(fit.surfaceDistance-2)<1e-7,mode+' must use posed geometry')
}
checks.push('morph and skinned poses are measured using their actual deformed vertices')
{
 const mesh=new InstancedMesh(new PlaneGeometry(20,20),new MeshBasicMaterial(),2)
 mesh.setMatrixAt(0,new Matrix4().makeTranslation(0,0,-4));mesh.setMatrixAt(1,new Matrix4().makeTranslation(0,0,3));mesh.computeBoundingBox();mesh.updateMatrixWorld(true)
 const fit=fitEvidenceClipping(new PerspectiveCamera(32,1,.000001,100),new Box3().setFromObject(mesh),mesh)
 assert.equal(fit.strategy,'surface-distance');assert.equal(fit.surfaceDistance,3);assert.equal(fit.trianglesChecked,4)
}
checks.push('instanced meshes use each drawn instance transform, not the untransformed shared buffer')
console.log(JSON.stringify({checks},null,2))

