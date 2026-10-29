import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import React, { act } from 'react'

// Offline only: actual component/cache/queue with in-memory storage and a mocked GPU boundary.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { JSDOM } = await import(pathToFileURL(process.env.GEN3D_UI_TEST_RUNTIME).href)
const dom = new JSDOM('<div id="root"></div>', { url: 'https://offline.invalid/' })
for (const key of ['window','document','navigator','HTMLElement','HTMLCanvasElement','Node','Event']) Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.fetch = () => { throw Error('REAL NETWORK FORBIDDEN') }
const { createRoot } = await import('react-dom/client')
const observations = new Map()
globalThis.IntersectionObserver = class {
  constructor(callback) { this.callback = callback }
  observe(element) { this.element = element; observations.set(element, this.callback) }
  disconnect() { observations.delete(this.element) }
}
let idleId = 0
const idle = new Map()
window.requestIdleCallback = callback => { const id = ++idleId; idle.set(id, callback); return id }
window.cancelIdleCallback = id => idle.delete(id)
const F = globalThis.__thumbnailTest = { requests: [], cancelled: [], renders: [], loads: [], activeLoads: 0, maxLoads: 0, created: 0, released: 0 }
const out = path.join(root, '.verification/model-thumbnails')
await fs.mkdir(out, { recursive: true })
const entry = path.join(out, 'entry.ts')
await fs.writeFile(entry, `export {ModelThumbnail} from '../../src/ModelThumbnail';export * from '../../src/modelThumbnailCache'`)
await build({ root, configFile: false, publicDir: false, logLevel: 'silent', plugins: [{ name: 'no-gpu', enforce: 'pre', resolveId(source, importer) { if (source === './modelEvidenceRenderer' && importer?.replaceAll('\\','/').endsWith('/src/ModelThumbnail.tsx')) return '\0thumbnail-render' }, load(id) { if (id === '\0thumbnail-render') return `export function createModelThumbnailImage(url,cancelled){return new Promise((resolve,reject)=>globalThis.__thumbnailTest.requests.push({url,cancelled,resolve,reject}))}` } }, react()], build: { ssr: entry, outDir: out, emptyOutDir: false, rollupOptions: { output: { entryFileNames: 'component.mjs' } } } })
const { ModelThumbnail, modelThumbnailIdentity, readModelThumbnail, saveModelThumbnail } = await import(pathToFileURL(path.join(out, 'component.mjs')).href)
const checks = []
const model = { fileName: 'model-a.glb', modelUrl: '/models/model-a.glb', fileSize: 200, updatedAt: '2026-10-21T00:00:00Z', frontYaw: 90 }
const identity = modelThumbnailIdentity(model)
assert.equal(identity.key, modelThumbnailIdentity({ ...model, id: 'LOCAL-999' }).key)
for (const variant of [{ fileName:'model-b.glb', modelUrl:'/models/model-b.glb' }, { fileSize: 201 }, { updatedAt:'2026-10-22T00:00:00Z' }, { frontYaw:180 }, { modelUrl:'https://different.invalid/models/model-a.glb' }]) assert.notEqual(identity.key, modelThumbnailIdentity({ ...model, ...variant }).key)
checks.push('cache follows file/source/revision/orientation, never the mutable LOCAL number')
const app = createRoot(document.querySelector('#root'))
async function settle(fn = () => {}) { await act(async () => { fn(); await new Promise(resolve => setImmediate(resolve)) }) }
async function show(props) { await settle(() => app.render(React.createElement(ModelThumbnail, props))) }
async function visible(value) { await settle(() => { for (const callback of observations.values()) callback([{ isIntersecting:value }]) }) }
async function runIdle() { await settle(() => { const pending = [...idle.values()]; idle.clear(); pending.forEach(callback => callback({})) }) }
const image = 'data:image/jpeg;base64,cGhvdG8='
await show({ cacheKey: identity.key, url: identity.url })
await runIdle(); assert.equal(F.requests.length, 0)
await visible(true); await runIdle(); assert.equal(F.requests.length, 1)
await settle(() => F.requests[0].resolve(image))
assert.equal(document.querySelector('img')?.getAttribute('src'), image)
assert.equal(document.querySelector('img')?.getAttribute('loading'), 'lazy')
assert.equal(document.querySelector('img')?.getAttribute('alt'), '')
assert.equal(document.querySelectorAll('canvas').length, 0)
await show({ cacheKey: identity.key, url: identity.url, paused:true }); await runIdle(); assert.equal(F.requests.length, 1)
checks.push('only visible rows request static images; cached images stay available while evaluation is running')
await show({ cacheKey:'paused', url:'/models/paused.glb', paused:true }); assert.equal(document.querySelector('img'), null)
await runIdle(); assert.equal(F.requests.length, 1)
await show({ cacheKey:'paused', url:'/models/paused.glb', paused:false }); await runIdle(); assert.equal(F.requests.length, 2)
await show({ cacheKey:'paused', url:'/models/paused.glb', paused:true }); assert.equal(F.requests[1].cancelled(), true)
await settle(() => F.requests[1].resolve(image)); assert.equal(document.querySelector('img'), null)
checks.push('evaluation/focus pause cancels pending work and ignores late results')
await show({ cacheKey:'old', url:'/models/old.glb' }); await runIdle(); const old = F.requests.at(-1)
await show({ cacheKey:'new', url:'/models/new.glb' }); await runIdle(); const latest = F.requests.at(-1)
assert.equal(old.cancelled(), true)
await settle(() => old.resolve(image)); assert.equal(document.querySelector('img'), null)
await settle(() => latest.resolve(image)); assert(document.querySelector('img'))
await settle(() => document.querySelector('img').dispatchEvent(new Event('error')))
assert.equal(document.querySelector('img'), null); assert.equal(document.querySelector('span').dataset.thumbnailState, 'unavailable')
assert.equal(await readModelThumbnail('new'), undefined)
checks.push('rapid file changes cannot show a stale thumbnail; broken image falls back without a broken-image icon')
await show({ cacheKey:'hidden', url:'/models/hidden.glb' }); await runIdle(); const hidden = F.requests.at(-1)
await visible(false); assert.equal(hidden.cancelled(), true)
await settle(() => hidden.reject(Error('cancelled')))
assert.equal(document.querySelector('span').dataset.thumbnailState, 'pending')
await visible(true); await runIdle(); await settle(() => F.requests.at(-1).reject(Error('bad model')))
assert.equal(document.querySelector('span').dataset.thumbnailState, 'unavailable')
await saveModelThumbnail('offline-cache', image); assert.equal(await readModelThumbnail('offline-cache'), image)
await settle(() => app.unmount())
checks.push('offscreen/unmounted work is cancelled; failed models and unavailable browser storage do not break navigation')

// Exercise the actual shared render queue, camera framing, output dimensions and disposal.
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, 'getContext', { value() { return { createRadialGradient() { return { addColorStop() {} } }, fillRect() {} } } })
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, 'toDataURL', { value() { return image } })
const rendererPath = path.join(root, 'src/modelEvidenceRenderer.ts').replaceAll('\\','/')
const loader = `import {Group,Mesh,BoxGeometry,MeshStandardMaterial} from 'three';export async function loadModelAsset(url){const F=globalThis.__thumbnailTest;F.loads.push(url);F.maxLoads=Math.max(F.maxLoads,++F.activeLoads);await new Promise(resolve=>setImmediate(resolve));F.activeLoads--;const g=new Group();const geometry=new BoxGeometry(1,2,1);geometry.addEventListener('dispose',()=>F.released++);g.add(new Mesh(geometry,new MeshStandardMaterial()));return g}`
await build({ root, configFile: false, publicDir: false, logLevel: 'silent', plugins: [{ name:'fake-gpu-actual-queue', enforce:'pre', resolveId(source, importer) { if (source === './modelAssetLoader' && importer?.replaceAll('\\','/') === rendererPath) return '\0thumbnail-loader' }, load(id) { if (id === '\0thumbnail-loader') return loader }, transform(code,id) { if (id.replaceAll('\\','/') !== rendererPath) return; assert(code.includes('Vector3, WebGLRenderer }')); return code.replace('Vector3, WebGLRenderer }', 'Vector3, WebGLRenderer as RealRenderer }') + `\nvoid RealRenderer;class WebGLRenderer {domElement=document.createElement('canvas');shadowMap={};width=0;height=0;constructor(){globalThis.__thumbnailTest.created++}setPixelRatio(){}setSize(w,h){this.width=w;this.height=h}render(scene,camera){globalThis.__thumbnailTest.renders.push({width:this.width,height:this.height,aspect:camera.aspect,view:camera.view,position:camera.position.toArray(),shadows:scene.children.filter(o=>o.isLight).some(o=>o.castShadow)})}}` } }], build: { ssr: rendererPath, outDir: out, emptyOutDir:false, rollupOptions: { output: { entryFileNames:'renderer.mjs' } } } })
const renderer = await import(pathToFileURL(path.join(out,'renderer.mjs')).href)
const a = renderer.createModelThumbnailImage('/models/a.glb')
const b = renderer.createModelThumbnailImage('/models/b.glb')
const globalShots = renderer.createModelEvidenceImages('/models/evidence.glb')
await Promise.all([a,b,globalShots])
assert.deepEqual(F.loads, ['/models/a.glb','/models/evidence.glb','/models/b.glb'])
assert.equal(F.maxLoads,1);assert.equal(F.created,1)
assert.equal(F.renders.filter(r=>r.width===160&&r.height===160).length,2)
assert.equal(F.renders.filter(r=>r.width===720&&r.height===460).length,7)
assert(F.renders.filter(r=>r.width===160).every(r=>r.aspect===1&&!r.view&&!r.shadows))
assert(F.renders.filter(r=>r.width===720).every(r=>r.shadows))
checks.push('one shared preview renderer, serial model loading, one 160px whole-model frame; AI evidence takes priority and retains its seven 720px views')
const before = F.loads.length
await assert.rejects(renderer.createModelThumbnailImage('/models/cancelled.glb',()=>true))
assert.equal(F.loads.length,before)
await new Promise(resolve=>setImmediate(resolve))
let cancelled = false
const releasedBefore = F.released
const inFlight = renderer.createModelThumbnailImage('/models/in-flight.glb',()=>cancelled)
assert.equal(F.loads.at(-1), '/models/in-flight.glb')
cancelled=true
const framesBefore=F.renders.length
await assert.rejects(inFlight)
assert.equal(F.renders.length,framesBefore)
assert.equal(F.released, releasedBefore+1, 'cancelled loaded asset is disposed')
checks.push('cancelled requests skip loading/rendering as applicable, and loaded model resources are released')
const report={checks,realNetworkCalls:0,realAiCalls:0,liveBrowserUsed:false,gpuRendering:'mocked boundary; live visual acceptance not performed'}
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2))
