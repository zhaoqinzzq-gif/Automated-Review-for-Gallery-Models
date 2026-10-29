import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {Box3,DoubleSide,Group,Mesh,MeshBasicMaterial,PerspectiveCamera,PlaneGeometry,Raycaster,Sphere,Vector2,Vector3} from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {createModelViewerCamera,createViewerNavigation,browsingCamera,evidenceOrbitTarget,pickViewerSurface,updateBrowsingClipping,modelViewerFov} from '../src/viewerNavigation.ts'
import {restoreInspectionCamera,saveInspectionCamera} from '../src/inspectionCamera.ts'
const {JSDOM}=await import(pathToFileURL(process.env.GEN3D_UI_TEST_RUNTIME).href)
const dom=new JSDOM('<canvas></canvas>',{url:'https://offline.invalid/'})
for(const key of ['window','document','HTMLElement','HTMLCanvasElement','Node','Event','MouseEvent','WheelEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true})
globalThis.fetch=()=>{throw Error('NO NETWORK OR INFERENCE')}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),checks=[]
const canvas=document.querySelector('canvas')
Object.defineProperty(canvas,'clientWidth',{get:()=>900});Object.defineProperty(canvas,'clientHeight',{get:()=>600})
canvas.getBoundingClientRect=()=>({left:0,top:0,width:900,height:600,right:900,bottom:600})
canvas.setPointerCapture=()=>{};canvas.releasePointerCapture=()=>{}
const model=new Group();model.add(new Mesh(new PlaneGeometry(4,4),new MeshBasicMaterial({side:DoubleSide})));model.updateMatrixWorld(true)
const sphere=new Box3().setFromObject(model).getBoundingSphere(new Sphere())
const original=new PerspectiveCamera(2.1238357870659503,720/460,.001,100);original.position.set(0,0,6);original.lookAt(0,0,0);original.rotateZ(.3);original.setViewOffset(720,460,420,190,86.4,55.2);original.updateMatrixWorld(true)
const saved=saveInspectionCamera(original),savedBytes=JSON.stringify(saved)
const camera=createModelViewerCamera(1.5),controls=new OrbitControls(camera,canvas);controls.enableDamping=false
let focused=0
const nav=createViewerNavigation({camera,controls,canvas,model,sphere,aspect:()=>1.5,onRefocus:()=>focused++})
controls.addEventListener('change',()=>{if(!nav.changing){nav.updateClipping();camera.updateMatrixWorld(true)}})
const optical=cam=>({fov:cam.fov,zoom:cam.zoom,aspect:cam.aspect,filmGauge:cam.filmGauge,filmOffset:cam.filmOffset,view:cam.view,up:cam.up.toArray()})
const orbit=()=>({minDistance:controls.minDistance,maxDistance:controls.maxDistance,rotate:controls.rotateSpeed,pan:controls.panSpeed,zoom:controls.zoomSpeed,screenSpacePanning:controls.screenSpacePanning})
const baseline=optical(createModelViewerCamera(1.5));assert.equal(baseline.fov,32);assert.equal(modelViewerFov,32)
camera.position.set(0,0,8);camera.lookAt(0,0,0);controls.target.set(0,0,0);nav.useWholeModel();controls.update();const fullOrbit=orbit()
nav.focusEvidence(saved)
assert.deepEqual(optical(camera),baseline,'no captured FOV, crop, film or up parameters may enter the visible camera')
assert.deepEqual(orbit(),fullOrbit,'same orbit/pan/zoom limits in whole and local views')
const actual=pickViewerSurface(model,original);assert(actual)
assert(controls.target.distanceTo(actual)<1e-9)
const projected=controls.target.clone().project(camera);assert(Math.hypot(projected.x,projected.y)<1e-9)
assert.notDeepEqual(camera.projectionMatrix.toArray(),original.projectionMatrix.toArray())
assert.equal(JSON.stringify(saved),savedBytes)
const firstPosition=camera.position.clone(),initialFocusCamera=saveInspectionCamera(camera)
checks.push('evidence focus uses original whole-model32deg optics and same controls from frame one, including a2.1deg off-axis capture; focus remains centred')
function pointer(type,x,y,element=canvas){const e=new MouseEvent(type,{bubbles:true,clientX:x,clientY:y,button:0,buttons:type==='pointerup'?0:1});Object.defineProperties(e,{pointerId:{value:1},pointerType:{value:'mouse'}});element.dispatchEvent(e)}
pointer('pointerdown',450,300);pointer('pointerup',450,300,document)
assert.deepEqual(saveInspectionCamera(camera),initialFocusCamera,'a click cannot switch camera state')
const distance=camera.position.distanceTo(controls.target)
canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:100,clientX:450,clientY:300}))
assert.deepEqual(optical(camera),baseline)
const zoomRatio=camera.position.distanceTo(controls.target)/distance
assert(zoomRatio>1&&zoomRatio<1.2,'first wheel only dollies; no hidden projection transition')
const pivot=controls.target.clone();controls.rotateLeft(.15);assert(controls.target.distanceTo(pivot)<1e-9);assert(Math.abs(pivot.clone().project(camera).x)<1e-9)
const beforePan=controls.target.clone();controls.pan(20,0);assert(Math.abs(beforePan.clone().project(camera).x-40/900)<1e-7)
checks.push('click/firstwheel/drag retain identical optics; real OrbitControls rotation and pan remain centred and screen-scaled')
canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:100000,clientX:450,clientY:300}))
assert(camera.position.distanceTo(controls.target)>=sphere.radius*90)
for(const v of [[-2,-2,0],[-2,2,0],[2,2,0],[2,-2,0]]){const p=new Vector3(...v).project(camera);assert(Math.abs(p.x)<1&&Math.abs(p.y)<1&&p.z<1&&p.z>-1)}
assert(camera.far>camera.position.distanceTo(sphere.center)+sphere.radius)
assert.deepEqual(optical(camera),baseline)
checks.push('same-camera pullback to full model: all corners visible inside dynamically extended clip planes')
nav.focusEvidence(saved);assert.deepEqual(optical(camera),baseline);assert(camera.position.distanceTo(firstPosition)<1e-9)
pointer('pointerdown',450,300);pointer('pointermove',465,300,document);pointer('pointerup',465,300,document)
assert.deepEqual(optical(camera),baseline)
nav.focusEvidence(saved)
const hit=pickViewerSurface(model,camera,new Vector2(.1,0));assert(hit)
canvas.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,clientX:495,clientY:300,button:0}))
assert(controls.target.distanceTo(hit)<1e-8);assert.equal(focused,1);assert(Math.abs(hit.clone().project(camera).x)<1e-8);assert.deepEqual(optical(camera),baseline)
const cameraBytes=JSON.stringify(saveInspectionCamera(camera)),targetBytes=controls.target.toArray()
canvas.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,clientX:-10000,clientY:-10000,button:0}))
assert.equal(JSON.stringify(saveInspectionCamera(camera)),cameraBytes);assert.deepEqual(controls.target.toArray(),targetBytes)
checks.push('re-locate uses same standard camera immediately; doubleclick refocus moves target only, background clicks do nothing')
// Returning to whole-model framing must use the exact same optical preset.
camera.copy(createModelViewerCamera(1.5));camera.position.set(0,0,8);camera.lookAt(0,0,0);controls.target.set(0,0,0);nav.useWholeModel();controls.update()
assert.deepEqual(optical(camera),baseline);assert.deepEqual(orbit(),fullOrbit)
const noSurface=new Group(),fallback=evidenceOrbitTarget(noSurface,original,sphere),probe=new Raycaster();probe.setFromCamera(new Vector2(),original)
assert(probe.ray.distanceToPoint(fallback)<1e-8);assert(fallback.clone().sub(original.position).dot(probe.ray.direction)>0)
assert.deepEqual(optical(browsingCamera(original,fallback,sphere,1.5)),baseline)
checks.push('whole-model reset and no-surface/hole fallback share the standard camera, without adopting screenshot framing')
for(const radius of [1e-7,1,1e6]){
 const bounds=new Sphere(new Vector3(1,-2,3).multiplyScalar(radius),radius),target=bounds.center.clone()
 for(const distance of [radius*.0001,radius*3,radius*100]){
  const cam=createModelViewerCamera(1.5);cam.position.copy(target).add(new Vector3(0,0,distance));cam.lookAt(target);updateBrowsingClipping(cam,target,bounds);cam.updateMatrixWorld(true)
  assert(cam.near>0&&cam.near<distance&&cam.far>cam.near);assert(cam.far>cam.position.distanceTo(bounds.center)+bounds.radius)
 }
}
checks.push('automatic clipping remains valid at small/large scene scales and near/far browsing distances')
const records=JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8')),beforeRecords=JSON.stringify(records)
let tested=0,crops=0,narrow=0
for(const record of Object.values(records)){
 const seen=new Set()
 function walk(value){if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(walk);return}
  const saved=value.camera
  if(saved&&Array.isArray(saved.position)&&saved.fov){const key=JSON.stringify(saved);if(!seen.has(key)){seen.add(key);const old=restoreInspectionCamera(saved),fakeBounds=new Sphere(new Vector3(),Math.max(old.position.length()/4,.001)),anchor=evidenceOrbitTarget(noSurface,old,fakeBounds),next=browsingCamera(old,anchor,fakeBounds,1.5);assert.deepEqual(optical(next),baseline);assert([...next.position,...next.projectionMatrix.elements].every(Number.isFinite));const c=anchor.clone().project(next);assert(Math.hypot(c.x,c.y)<1e-5);assert(Math.abs(c.z)<1);tested++;if(saved.view)crops++;if(saved.fov<10)narrow++}}
  for(const child of Object.values(value))walk(child)
 }
 walk(record.evaluation)
}
assert.equal(JSON.stringify(records),beforeRecords)
checks.push(`all${tested}saved camera records locate using whole-model optics without changing evidence (${crops}crops,${narrow}narrow-FOV captures)`)
nav.focusEvidence(saved);const beforeDispose=focused;nav.dispose();controls.dispose();canvas.dispatchEvent(new MouseEvent('dblclick',{clientX:450,clientY:300,bubbles:true}));assert.equal(focused,beforeDispose)
model.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}})
checks.push('cleanup releases focus listener; no per-gesture camera-transition listeners remain')
const report={checks,modelViewerFov,savedCamerasTested:tested,realOrbitControls:true,networkCalls:0,aiCalls:0,modelFilesLoaded:0,savedResultsChanged:false,gpuRendering:false,liveBrowserUsed:false}
const output=path.join(root,'.verification/viewer-navigation');await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
