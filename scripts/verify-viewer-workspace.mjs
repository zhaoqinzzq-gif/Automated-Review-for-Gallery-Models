import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'vite'
import react from '@vitejs/plugin-react'
import React,{act} from 'react'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const {JSDOM}=await import(pathToFileURL(process.env.GEN3D_UI_TEST_RUNTIME||path.resolve(root,'../test-runtime/node_modules/jsdom/lib/api.js')).href)
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid/'})
for(const k of ['window','document','navigator','HTMLElement','HTMLCanvasElement','Node','Event','MouseEvent','WheelEvent'])Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true})
const {createRoot}=await import('react-dom/client')
globalThis.IS_REACT_ACT_ENVIRONMENT=true
globalThis.fetch=()=>{throw Error('NO NETWORK')}
let intersect,observers=0
class IO{constructor(callback){intersect=callback;observers++}observe(){}disconnect(){}}
const resizeCallbacks=new Set();class RO{constructor(callback){this.cb=callback;resizeCallbacks.add(callback)}observe(){this.cb()}disconnect(){resizeCallbacks.delete(this.cb)}}
globalThis.IntersectionObserver=IO;globalThis.ResizeObserver=RO
let stageWidth=900,stageHeight=600
Object.defineProperty(dom.window.HTMLElement.prototype,'clientWidth',{get(){return this.tagName==='CANVAS'?(parseFloat(this.style.width)||stageWidth):stageWidth}})
Object.defineProperty(dom.window.HTMLElement.prototype,'clientHeight',{get(){return this.tagName==='CANVAS'?(parseFloat(this.style.height)||stageHeight):stageHeight}})
dom.window.HTMLCanvasElement.prototype.getBoundingClientRect=function(){return{left:0,top:0,right:this.clientWidth,bottom:this.clientHeight,width:this.clientWidth,height:this.clientHeight}}
dom.window.HTMLCanvasElement.prototype.setPointerCapture=function(){};dom.window.HTMLCanvasElement.prototype.releasePointerCapture=function(){}
const F=globalThis.__viewerTest={created:0,disposed:0,loads:[],renders:0,selected:[],cleared:0,pending:[]}
const out=path.join(root,'.verification','viewer-ui'),viewer=path.join(root,'src/ModelViewer.tsx').replaceAll('\\','/')
const mocks={
 './modelAssetLoader':`import {Group,Mesh,PlaneGeometry,MeshBasicMaterial,DoubleSide} from 'three';export async function loadModelAsset(url){globalThis.__viewerTest.loads.push(url);const model=new Group();model.add(new Mesh(new PlaneGeometry(4,4),new MeshBasicMaterial({side:DoubleSide})));return model}`,
 './modelEvidenceRenderer':`import {Vector3,Box3,Sphere} from 'three';export function addContactShadow(){};export function addStudioLights(){};export function centerModel(){return{sphere:new Sphere(new Vector3(),1),box:new Box3(new Vector3(-1,-1,-1),new Vector3(1,1,1))}};export function configureRenderer(){};export function disposeObjectResources(){};export function frameCamera(camera){camera.position.set(0,0,3);camera.lookAt(0,0,0);return new Vector3()};export function prepareModel(m){return m};export function setTripoBackground(){return{dispose(){}}}`,
 './inspectionChannels':`export function createInspectionChannels(){return{display(channel){globalThis.__viewerTest.selected.push(channel)},dispose(){}}}`,
 './inspectionLighting':`export function applyInspectionLighting(){return()=>{}}`,
}
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'cpu-viewer-fixture',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/')===viewer&&mocks[source])return '\0viewer-mock:'+source},load(id){if(id.startsWith('\0viewer-mock:'))return mocks[id.slice('\0viewer-mock:'.length)]},transform(code,id){if(id.replaceAll('\\','/')!==viewer)return;code=code.replace('WebGLRenderer }','WebGLRenderer as RealWebGLRenderer }');return code+`\nclass WebGLRenderer {domElement=document.createElement('canvas');constructor(){globalThis.__viewerTest.created++}setPixelRatio(){}setSize(){}render(){globalThis.__viewerTest.renders++}dispose(){globalThis.__viewerTest.disposed++}forceContextLoss(){}}\nvoid RealWebGLRenderer;`}},react()],build:{ssr:viewer,outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'viewer.mjs'}}}})
const {ModelPreview}=await import(pathToFileURL(path.join(out,'viewer.mjs')).href)
const {PerspectiveCamera}=await import('three');const {saveInspectionCamera}=await import('../src/inspectionCamera.ts')
const container=document.getElementById('root'),app=createRoot(container)
const settle=async(fn)=>act(async()=>{await fn?.();await new Promise(r=>setTimeout(r,10))})
let focusCalls=0
let props={url:'/models/a.glb',label:'model a',evidence:null,focused:false,onToggleFocus:()=>focusCalls++,onClearEvidence:()=>F.cleared++}
await settle(()=>app.render(React.createElement(ModelPreview,props)));assert.equal(F.created,0)
await settle(()=>intersect([{isIntersecting:true}]));assert.equal(F.created,1);assert.equal(F.loads.length,1)
props={...props,focused:true};await settle(()=>app.render(React.createElement(ModelPreview,props)));assert.equal(F.created,1);assert.equal(F.loads.length,1)
const saved=new PerspectiveCamera(2.1,1,.01,2);saved.position.set(0,0,3);saved.lookAt(0,0,0);saved.setViewOffset(720,460,410,180,100,70);saved.updateMatrixWorld(true)
props={...props,evidence:{region:'test region',channel:'geometry',screenshot:{status:'ready',modelUrl:'/models/a.glb',camera:saveInspectionCamera(saved),geometry:'fixture',detail:'fixture'}}};await settle(()=>app.render(React.createElement(ModelPreview,props)));assert.equal(F.loads.length,1);assert.equal(container.querySelector('canvas').dataset.channel,'geometry')
const buttons=()=>[...container.querySelectorAll('button')]
const evidenceBytes=JSON.stringify(props.evidence)
const canvas=container.querySelector('canvas')
const cameraState=()=>JSON.parse(canvas.dataset.camera)
assert.equal(cameraState().fov,32);assert.equal(cameraState().view,undefined);assert.equal(cameraState().aspect,stageWidth/stageHeight)
assert.notDeepEqual(cameraState(),saveInspectionCamera(saved))
assert.equal(canvas.dataset.viewMode,'evidence-focus');assert.equal(canvas.clientWidth,stageWidth)
assert(container.textContent.includes('已定位疑点'));assert(!buttons().some(b=>b.textContent==='恢复证据视角'))
const firstFocus=cameraState()
await settle(()=>canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:100,clientX:100,clientY:100})))
assert.equal(canvas.dataset.viewMode,'evidence-focus');assert.equal(cameraState().fov,32);assert.equal(cameraState().view,undefined);assert.equal(canvas.dataset.channel,'geometry')
assert.equal(F.loads.length,1);assert.equal(F.created,1)
const browsePosition=cameraState().position
stageWidth=1200;stageHeight=650
await settle(()=>{for(const resize of resizeCallbacks)resize()})
assert.equal(cameraState().aspect,1200/650);assert.deepEqual(cameraState().position,browsePosition)
await settle(()=>buttons().find(b=>b.textContent==='重新定位疑点').click())
assert.equal(cameraState().fov,32);assert.equal(cameraState().view,undefined);assert.equal(cameraState().aspect,1200/650)
assert.equal(canvas.dataset.viewMode,'evidence-focus')
const relocated=cameraState()
await settle(()=>canvas.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,button:0,clientX:canvas.clientWidth/2+10,clientY:canvas.clientHeight/2})))
assert.equal(canvas.dataset.viewMode,'evidence-focus');assert(container.textContent.includes('已重新聚焦'));assert.equal(canvas.dataset.channel,'geometry')
await settle(()=>buttons().find(b=>b.textContent==='重新定位疑点').click())
assert.equal(JSON.stringify(props.evidence),evidenceBytes,'interactive viewing never rewrites saved evidence')
assert.deepEqual(cameraState(),relocated);assert.equal(F.loads.length,1)
await settle(()=>buttons().find(b=>b.textContent==='查看完整模型').click());assert.equal(F.cleared,1);assert.equal(container.querySelector('canvas').dataset.viewMode,'model');assert.equal(cameraState().fov,firstFocus.fov);assert.equal(cameraState().view,undefined)
let fullscreen=null;Object.defineProperty(document,'fullscreenElement',{get:()=>fullscreen,configurable:true});dom.window.HTMLElement.prototype.requestFullscreen=async function(){fullscreen=this;document.dispatchEvent(new dom.window.Event('fullscreenchange'))};document.exitFullscreen=async()=>{fullscreen=null;document.dispatchEvent(new dom.window.Event('fullscreenchange'))}
await settle(()=>buttons().find(b=>b.textContent==='全屏').click());assert(buttons().some(b=>b.textContent==='退出全屏'));assert.equal(F.loads.length,1)
await settle(()=>buttons().find(b=>b.textContent==='退出全屏').click());assert(buttons().some(b=>b.textContent==='全屏'))
props={...props,url:'/models/b.glb',label:'model b',evidence:null};await settle(()=>app.render(React.createElement(ModelPreview,props)));assert.equal(F.created,2);assert.equal(F.disposed,1);assert.equal(container.querySelectorAll('canvas').length,1)
await settle(()=>app.unmount());assert.equal(F.created,F.disposed);assert.equal(container.querySelectorAll('canvas').length,0)
// The secondary evidence dialog also uses the full-model optical preset immediately.
const evidenceViewer=path.join(root,'src/EvidenceModelViewer.tsx').replaceAll('\\','/')
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'evidence-dialog-cpu-fixture',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/')===evidenceViewer&&mocks[source])return '\0evidence-dialog-mock:'+source},load(id){if(id.startsWith('\0evidence-dialog-mock:'))return mocks[id.slice('\0evidence-dialog-mock:'.length)]},transform(code,id){if(id.replaceAll('\\','/')!==evidenceViewer)return;return code.replace('WebGLRenderer }','WebGLRenderer as RealWebGLRenderer }')+`
class WebGLRenderer {domElement=document.createElement('canvas');constructor(){globalThis.__viewerTest.created++}setPixelRatio(){}setSize(){}render(){globalThis.__viewerTest.renders++}dispose(){globalThis.__viewerTest.disposed++}forceContextLoss(){}}
void RealWebGLRenderer;`}},react()],build:{ssr:evidenceViewer,outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'evidence-dialog.mjs'}}}})
const {EvidenceModelViewer}=await import(pathToFileURL(path.join(out,'evidence-dialog.mjs')).href)
const dialogRoot=createRoot(container),dialogShot={status:'ready',camera:saveInspectionCamera(saved),detail:'data:image/jpeg;base64,AAAA',geometry:'data:image/jpeg;base64,BBBB',note:'fixture'}
const beforeDialog=JSON.stringify(dialogShot)
await settle(()=>dialogRoot.render(React.createElement(EvidenceModelViewer,{modelUrl:'/models/dialog.glb',screenshot:dialogShot,initialChannel:'geometry',region:'fixture region',onClose:()=>{}})))
const dialog=document.querySelector('.evidence-viewer-dialog'),dialogCanvas=dialog.querySelector('canvas')
assert.equal(dialogCanvas.dataset.viewMode,'evidence-focus');const dialogFocus=JSON.parse(dialogCanvas.dataset.camera);assert.equal(dialogFocus.fov,32);assert.equal(dialogFocus.view,undefined)
assert(dialog.querySelectorAll('figcaption')[1].textContent.includes('疑点定位'))
await settle(()=>dialogCanvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:100,clientX:100,clientY:100})))
assert.equal(dialogCanvas.dataset.viewMode,'evidence-focus');assert.equal(JSON.parse(dialogCanvas.dataset.camera).fov,32)
await settle(()=>[...dialog.querySelectorAll('button')].find(b=>b.textContent==='重新定位疑点').click())
assert.deepEqual(JSON.parse(dialogCanvas.dataset.camera),dialogFocus);assert.equal(JSON.stringify(dialogShot),beforeDialog)
await settle(()=>dialogRoot.unmount());assert.equal(F.created,F.disposed);assert.equal(document.querySelectorAll('canvas').length,0)
const result={checks:['one renderer','focus does not reload model','evidence geometry view uses existing model','evidence immediately uses32deg whole-model optics/full viewport; wheel never changes optics/channel','free resize keeps camera position without reload','re-locate and doubleclick retain full-model optics; saved evidence immutable','whole-model reset','fullscreen controls','switch disposes old renderer','unmount releases renderer','secondary evidence dialog also immediately uses standard optics with re-locate and cleanup'],created:F.created,disposed:F.disposed,network:0,webglExecuted:false,observations:observers}
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(result,null,2));console.log(result)
