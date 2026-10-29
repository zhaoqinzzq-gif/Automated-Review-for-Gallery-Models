import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'vite'
import reactPlugin from '@vitejs/plugin-react'
import React,{act} from 'react'

// In-memory DOM only: no browser, localhost, user store, WebGL or AI network access.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const runtime=process.env.GEN3D_UI_TEST_RUNTIME || path.resolve(root,'../test-runtime/node_modules/jsdom/lib/api.js')
const {JSDOM}=await import(pathToFileURL(runtime).href)
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://offline.invalid/'})
for(const key of ['window','document','navigator','HTMLElement','HTMLDialogElement','Node','Event','MouseEvent','KeyboardEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true})
const {createRoot}=await import('react-dom/client')
const errors=[]
const originalError=console.error
console.error=(...args)=>{errors.push(args.map(String).join(' '));originalError(...args)}
globalThis.IS_REACT_ACT_ENVIRONMENT=true
globalThis.fetch=()=>{throw Error('REAL NETWORK FORBIDDEN')}
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
dom.window.scrollTo=()=>{}
dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
const output=path.join(root,'.verification','workspace-ui')
const mock={
 'virtual:local-control':`export function startLocalTiming(input){const F=globalThis.__workspaceTest;const run={input,stages:[],status:'running'};(F.timings??=[]).push(run);return{progress(stage){run.stages.push(stage)},finish(status,details){run.status=status;run.details=details}}}`,
 './aiGalleryJudge':`export function runAiGalleryJudge(input){return globalThis.__workspaceTest.judge(input)}`,
 './agentApi':`export function agentFetch(path,init){return globalThis.__workspaceTest.request(path,init)};export function agentUrl(path){return path};export function readAgentHealth(){return Promise.resolve({ok:true})};export function hasOwnEvaluationProxy(){return true}`,
 './ModelThumbnail':`import React from 'react';export function ModelThumbnail({cacheKey,url,paused}){return React.createElement('span',{className:'model-row-thumbnail','data-thumbnail-key':cacheKey,'data-thumbnail-url':url,'data-thumbnail-paused':String(paused)})}`,
 './modelEvidenceRenderer':`export function cancelPendingPreviewRenders(){};export function inspectModelResources(url){const scan=globalThis.__workspaceTest.resourceScan;if(!scan)throw Error('UNEXPECTED GEOMETRY SCAN');return scan(url)}`,
 './ModelViewer':`import React,{useEffect} from 'react';export function ModelPreview({url,evidence,focused,onToggleFocus,onClearEvidence}){useEffect(()=>{globalThis.__workspaceTest.viewerMounts++;return()=>globalThis.__workspaceTest.viewerUnmounts++},[url]);return React.createElement('div',{'data-viewer-url':url,'data-evidence-region':evidence?.region??'',className:'fixture-viewer'},React.createElement('button',{onClick:onToggleFocus},focused?'退出专注':'专注查看'),React.createElement('button',{onClick:onClearEvidence},'查看完整模型'))}`,
}
await build({root,configFile:false,publicDir:false,logLevel:'silent',define:{'import.meta.env.DEV':'true'},plugins:[{name:'isolated-ui-boundaries',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/').includes('/src/')&&mock[source])return '\0workspace-mock:'+source},load(id){if(id.startsWith('\0workspace-mock:'))return mock[id.slice('\0workspace-mock:'.length)]}},reactPlugin()],build:{ssr:path.join(root,'src/App.tsx'),outDir:output,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'app.mjs'}}}})
const {default:App}=await import(pathToFileURL(path.join(output,'app.mjs')).href)
const sourceRecords=Object.values(JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8')))
function evalFor(decision='PASS'){
 const seed=structuredClone(sourceRecords.find(r=>r.evaluation.policyDecision?.assessment.findingAssessments.length===0).evaluation)
 seed.appealScore=decision==='REVIEW'?.86:.95;seed.retentionProbability=.92
 seed.policyDecision.rawScores.appealScore=seed.appealScore
 seed.policyDecision.context.asset.textureCount=1;delete seed.policyDecision.context.materialResources;delete seed.materialResources
 seed.policyDecision.findings=[];seed.policyDecision.assessment.findingAssessments=[]
 seed.issues=[];seed.issueTags=[];seed.policyDecision.assessment.cumulativeDamage={unacceptable:false,findingIds:[],reason:''}
 seed.policyDecision.assessment.candidateAssessments=[];seed.policyDecision.context.geometry.candidates=[]
 if(decision==='REJECT'){
  seed.policyDecision.findings=[{findingId:'f',status:'confirmed',targetId:'whole-model',frameId:'global-front',region:'front panel',summary:'panel broken',evidence:'shown',category:'surface_breakage',dimension:'surface',impact:'major',comparison:'geometry'}]
  seed.policyDecision.assessment.findingAssessments=[{findingId:'f',groupId:'g',disposition:'defect',importance:'critical',impact:'unacceptable',display:'presentation',confidence:.99,reason:'visible break'}]
 }
 return seed
}
const row=(i)=>({id:'LOCAL-'+String(i).padStart(3,'0'),fileName:`model-${i}.glb`,modelUrl:`/models/model-${i}.glb`,prompt:`z-tripo-1234abcd Model ${i}`,visual:'prop',meshCount:1,triangleCount:2000,textureCount:1,materialCount:1,uvMeshCount:1})
const F=globalThis.__workspaceTest={rows:Array.from({length:20},(_,i)=>row(i+1)),store:{},requests:[],started:[],pending:new Map(),viewerMounts:0,viewerUnmounts:0,hold:false,failSave:false}
for(let i=1;i<=17;i++){const r=row(i);F.store[r.fileName]={modelId:r.id,fileName:r.fileName,judgeModel:'fixture',evaluatedAt:'2026-10-21T07:04:16.260Z',evaluation:evalFor(i===16?'PASS':i===17?'REJECT':'REVIEW')}}
F.request=async(url,init={})=>{
 F.requests.push({url,method:init.method??'GET'})
 if(url==='/api/model-storage/session')return Response.json({ok:true,token:'fixture'})
 if(url==='/api/model-storage/status')return Response.json({ok:true,directory:'D:/Fixture Models',defaultDirectory:'D:/Fixture Models',available:true,busy:false,job:null})
 if(url==='/api/model-storage/lease')return Response.json({ok:true,id:'fixture-lease'})
 if(url==='/models/manifest.json')return Response.json(F.rows)
 if(url.startsWith('/api/evaluations')){
  if(init.method==='POST'){if(F.failSave)return Response.json({ok:false,error:'fixture save failure'},{status:500});const body=JSON.parse(init.body);F.store[body.fileName]=body;return Response.json({ok:true})}
  if(init.method==='DELETE'){F.store={};return Response.json({ok:true})}
  return Response.json({revision:'fixture',evaluations:F.store})
 }
 if(url==='/api/evaluation-failures')return Response.json({ok:true})
 throw Error('Unexpected request '+url)
}
F.judge=input=>{F.started.push(input.id);input.onProgress('fixture observation');if(F.hold)return new Promise((resolve,reject)=>F.pending.set(input.id,{resolve,reject}));return Promise.resolve({model:'fixture',evaluation:evalFor('REVIEW')})}
const container=document.getElementById('root');let appRoot
const settle=async(fn=()=>{})=>{await act(async()=>{await fn();await new Promise(r=>setTimeout(r,20))})}
async function mount(){appRoot=createRoot(container);await settle(()=>appRoot.render(React.createElement(App)))}
async function unmount(){await settle(()=>appRoot.unmount());container.innerHTML=''}
const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label||b.getAttribute('aria-label')===label)
async function click(label){const b=button(label);assert(b,'missing button '+label);assert(!b.disabled,'disabled '+label);await settle(()=>b.click())}
const selected=()=>document.querySelector('.model-workspace')?.getAttribute('data-model-id')
async function search(value){const input=document.querySelector('input[type=search]');await settle(()=>{const setter=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))})}
const checks=[]
await mount()
assert.equal(F.timings?.length??0,0,'viewing saved results never starts timers')
for(const item of document.querySelectorAll('[data-list-model-id]')){
 const source=F.rows.find(r=>r.id===item.dataset.listModelId),thumb=item.querySelector('.model-row-thumbnail')
 assert(thumb,'every model row has one static thumbnail')
 assert.equal(thumb.dataset.thumbnailUrl,source.modelUrl+'?frontYaw=0')
 assert(thumb.dataset.thumbnailKey.includes(source.fileName))
}
assert.equal(document.querySelectorAll('[data-viewer-url]').length,1);assert.equal(F.started.length,0)
assert(!document.querySelector('.metric-strip'));assert(!document.querySelector('.classification-notice'));assert(!document.body.textContent.includes('限次测评'));checks.push('one selected viewer; no inference from mount; no obsolete banners/metric strip')
// Download/help controls are visible without More; test only synthetic links/clipboard, never the real browser.
const quickDownloads=[...document.querySelectorAll('.workspace-topbar .component-quick-download')]
assert.equal(quickDownloads.length,2)
for(const [index,link] of quickDownloads.entries()){
 assert(link.querySelector('.component-platform-icon'))
 assert(!link.closest('details,dialog'))
 assert(link.href.endsWith(index?'gen3d-eval-control-macos-arm64-1.4.0.zip':'gen3d-eval-control-windows-x64-1.4.0.zip'))
 assert.equal(link.getAttribute('download'),link.href.split('/').at(-1))
}
assert(!button('本地组件与帮助').closest('details,dialog'))
assert.equal(document.querySelectorAll('.component-setup-steps').length,0)
await click('本地组件与帮助')
assert.equal(document.querySelectorAll('dialog[open]').length,1)
assert.equal(document.querySelectorAll('.component-setup-steps > li').length,5)
assert(document.querySelector('.component-setup-steps').textContent.includes('login.cmd'))
assert(document.querySelector('.component-path').textContent.includes('%LOCALAPPDATA%'))
assert(!document.querySelector('.component-download-notice'),'help alone must not claim a download started')
await click('macOS · M 系列')
assert(document.querySelector('.component-setup-steps').textContent.includes('login.command'))
assert(document.querySelector('.component-path').textContent.includes('~/Library/Application Support/Gen3DEvalControl/app'))
assert(document.querySelector('.component-platform-note').textContent.includes('不支持 Intel'))
const clipboard=[]
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>clipboard.push(text)}})
await click('复制下载地址');assert(clipboard.at(-1).endsWith('gen3d-eval-control-macos-arm64-1.4.0.zip'))
await click('复制下载命令');assert(clipboard.at(-1).includes('shasum -a 256'));assert(!clipboard.at(-1).includes('install.command'))
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('fixture copy permission denied')}}})
await click('复制下载地址');const address=document.querySelector('input[aria-label="安装包地址"]');assert.equal(document.activeElement,address);assert.equal(address.selectionEnd,address.value.length)
const beforeReconnect=F.requests.length;await click('重新连接');assert(F.requests.length>beforeReconnect);assert.equal(F.started.length,0)
await click('关闭本地组件与帮助');assert.equal(document.querySelectorAll('dialog[open]').length,0)
let defaultPreventedBeforeFixture
const stopDownload=event=>{if(event.target.closest('.component-quick-download')){defaultPreventedBeforeFixture=event.defaultPrevented;event.preventDefault()}}
document.addEventListener('click',stopDownload)
await settle(()=>quickDownloads[0].click())
document.removeEventListener('click',stopDownload)
assert.equal(defaultPreventedBeforeFixture,false,'standalone browser keeps its real download link')
assert.equal(document.querySelectorAll('dialog[open]').length,1)
assert(document.querySelector('.component-setup-steps').textContent.includes('install.cmd'))
assert(document.querySelector('.component-download-notice'))
await click('关闭本地组件与帮助')
assert.equal(F.started.length,0);assert.equal(document.querySelectorAll('[data-viewer-url]').length,1)
const selfDescriptor=Object.getOwnPropertyDescriptor(window,'self')
Object.defineProperty(window,'self',{configurable:true,value:{}})
await click('本地组件与帮助');await click('关闭本地组件与帮助')
document.addEventListener('click',stopDownload)
await settle(()=>quickDownloads[1].click())
document.removeEventListener('click',stopDownload)
assert.equal(defaultPreventedBeforeFixture,true,'embedded preview uses copy-address fallback')
assert(document.querySelector('.component-help-details[open]'))
assert(document.querySelector('.component-download-notice').textContent.includes('内嵌'))
await click('关闭本地组件与帮助')
Object.defineProperty(window,'self',selfDescriptor)
checks.push('visible Windows/macOS links and a single help dialog; correct OS steps, clipboard fallback, connection refresh, no AI/download execution in fixtures')

await click('人工审核 15');assert.equal(selected(),'LOCAL-001');assert.equal(document.querySelectorAll('.workspace-model-row').length,12)
await click('下一页模型');assert.equal(selected(),'LOCAL-013');assert.equal(document.querySelectorAll('.workspace-model-row').length,3)
await settle(()=>document.querySelector('[data-list-model-id="LOCAL-014"]').click());assert.equal(selected(),'LOCAL-014')
await search('LOCAL-003');assert.equal(selected(),'LOCAL-003');assert.equal(document.querySelectorAll('.workspace-model-row').length,1)
await search('no-such-model');assert.equal(document.querySelectorAll('[data-viewer-url]').length,0);assert(document.body.textContent.includes('没有匹配'))
await click('清空模型搜索');assert.equal(document.querySelectorAll('[data-viewer-url]').length,1);checks.push('classification/page/search navigation selects one model with no AI calls')
// REVIEW sorts before search/pagination, and navigation follows score order rather than LOCAL ID.
for(const [i,score] of [[1,.83],[12,.865],[15,.8699]])F.store[`model-${i}.glb`].evaluation.appealScore=score
await click('同步');await click('人工审核 15');assert.equal(selected(),'LOCAL-015')
assert.deepEqual([...document.querySelectorAll('[data-list-model-id]')].slice(0,3).map(e=>e.dataset.listModelId),['LOCAL-015','LOCAL-012','LOCAL-002'])
await click('下一个模型');assert.equal(selected(),'LOCAL-012')
await click('下一页模型');assert.deepEqual([...document.querySelectorAll('[data-list-model-id]')].map(e=>e.dataset.listModelId),['LOCAL-013','LOCAL-014','LOCAL-001'])
await search('model-1');assert.deepEqual([...document.querySelectorAll('[data-list-model-id]')].map(e=>e.dataset.listModelId),['LOCAL-015','LOCAL-012','LOCAL-010','LOCAL-011','LOCAL-013','LOCAL-014','LOCAL-001'])
for(const i of [1,12,15])F.store[`model-${i}.glb`].evaluation.appealScore=.86
await click('同步');await click('清空模型搜索');await click('人工审核 15');assert.equal(selected(),'LOCAL-001');assert.equal(F.started.length,0)
checks.push('REVIEW appeal descending order drives page boundaries, search and next-model navigation without inference')
// Attach actual-style confirmed evidence: UI must label its acceptedness, not infer a new verdict.
const shot={status:'ready',detail:'data:image/jpeg;base64,AAAA',geometry:'data:image/jpeg;base64,BBBB',camera:{position:[0,0,3],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:1,near:.001,far:100}}
const evidenceEval=F.store['model-17.glb'].evaluation
evidenceEval.issues=[{region:'front panel',category:'surface_breakage',severity:.85,designIntentAmbiguity:.1,rationale:'panel broken',screenshot:shot}]
evidenceEval.localReview={status:'completed',targets:[]}
await click('同步');await click('拒绝 1');assert(document.querySelector('.acceptance-tag').textContent==='不可接受')
const beforeEvidenceCalls=F.started.length
await settle(()=>document.querySelector('.issue-image-button').click());assert.equal(document.querySelector('[data-viewer-url]').dataset.evidenceRegion,'front panel');assert.equal(F.started.length,beforeEvidenceCalls)
const oldMatchMedia=window.matchMedia;window.matchMedia=()=>({matches:true})
await settle(()=>document.querySelector('.issue-image-button').click());assert(document.querySelector('.model-inspector').hidden,'compact drawer closes after evidence click to reveal the model');assert.equal(document.querySelectorAll('[data-viewer-url]').length,1)
window.matchMedia=oldMatchMedia;await click('展开详情');assert(!document.querySelector('.model-inspector').hidden)
await click('查看完整模型');assert.equal(document.querySelector('[data-viewer-url]').dataset.evidenceRegion,'')
await click('人工审核 15');checks.push('real evidence labels and click-to-locate do not classify or invoke AI')

await click('专注查看');assert(document.querySelector('.workspace-app').classList.contains('focus-view'));assert(document.querySelector('.workspace-sidebar').hidden);assert.equal(document.querySelectorAll('[data-viewer-url]').length,1)
await settle(()=>document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert(!document.querySelector('.workspace-app').classList.contains('focus-view'))
await click('收起模型列表');assert(document.querySelector('.workspace-sidebar').hidden);await click('展开模型列表');assert(!document.querySelector('.workspace-sidebar').hidden)
const viewerBeforeTabs=document.querySelector('[data-viewer-url]'),mountsBeforeTabs=F.viewerMounts
const activeTab=()=>document.querySelector('[role=tab][aria-selected=true]')
assert.equal(activeTab().textContent,'评分详情','a model without issues opens scores directly')
assert(!document.querySelector('.workspace-detail-sections'),'no important sections left below the viewer')
assert(!document.querySelector('.raw-evaluation-report'),'large raw report remains on-demand')
const scoresPanel=document.querySelector('.inspector-scores');assert(!scoresPanel.hidden);assert(scoresPanel.querySelector('.dimension-bars'))
scoresPanel.scrollTop=80
await click('问题证据');assert(!document.querySelector('.inspector-evidence').hidden);assert(scoresPanel.hidden)
await click('评分详情');assert.equal(document.querySelector('.inspector-scores'),scoresPanel);assert.equal(scoresPanel.scrollTop,80,'tab scroll position is retained')
await click('模型信息');assert(!document.querySelector('.inspector-model').hidden);assert(document.querySelector('.inspector-model').textContent.includes('model-1.glb'))
await click('更多信息');assert(!document.querySelector('.inspector-more').hidden);assert(document.querySelector('.inspector-more').textContent.includes('人工评分与标记'));assert(!document.querySelector('.raw-evaluation-report'))
await settle(()=>activeTab().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})));assert(activeTab().textContent.startsWith('问题证据'));assert.equal(document.activeElement,activeTab())
await settle(()=>activeTab().dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true})));assert.equal(activeTab().textContent,'更多信息')
await click('收起详情');assert(document.querySelector('.model-inspector').hidden)
await click('评分详情');assert(!document.querySelector('.model-inspector').hidden);assert(!document.querySelector('.inspector-scores').hidden)
await click('关闭详情面板');assert(document.querySelector('.model-inspector').hidden)
await click('查看判定与评分');assert(!document.querySelector('.model-inspector').hidden);assert.equal(activeTab().textContent,'评分详情')
await click('专注查看');assert(document.querySelector('.model-inspector').hidden);assert(document.querySelector('.workspace-detail-toolbar').hidden)
await settle(()=>document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
assert(!document.querySelector('.model-inspector').hidden);assert(!document.querySelector('.workspace-detail-toolbar').hidden)
assert.equal(document.querySelector('[data-viewer-url]'),viewerBeforeTabs);assert.equal(F.viewerMounts,mountsBeforeTabs);assert.equal(F.started.length,0)
checks.push('reachable detail tabs, keyboard navigation, independent retained scroll, lazy reports, focus/collapse preserve the same viewer and do not call AI')

assert(!document.querySelector('#tripo-project-ids'));await click('导入模型');assert(document.querySelector('dialog[open] #tripo-project-ids'));await click('关闭导入模型');assert(!document.querySelector('#tripo-project-ids'));assert.equal(F.started.length,0)
checks.push('import is on demand; closing does not evaluate')
// Every pending item starts, even while a filtered review model is selected.
F.hold=true;await click('测评未测模型 (3)');assert([...document.querySelectorAll('.model-row-thumbnail')].every(e=>e.dataset.thumbnailPaused==='true'));assert.deepEqual(F.started.slice().sort(),['LOCAL-018','LOCAL-019','LOCAL-020']);assert.equal(F.pending.size,3);assert.equal(F.timings.length,3);assert(F.timings.every(t=>t.status==='running'&&t.input.trigger==='batch_pending'));assert(document.querySelector('.workspace-filters button[aria-pressed=true]').textContent.includes('未测评'))
await settle(()=>{for(const pending of F.pending.values())pending.resolve({model:'fixture',evaluation:evalFor('PASS')});F.pending.clear()})
assert.equal(F.rows.filter(r=>!F.store[r.fileName]).length,0);assert(F.timings.every(t=>t.status==='success'&&t.stages.includes('保存测评结果')));checks.push('batch evaluates all pending models independently of search/visible page')
await click('通过 4');assert.equal(document.querySelectorAll('[data-viewer-url]').length,1)
const id=selected(),file=F.rows.find(r=>r.id===id).fileName,previous=JSON.stringify(F.store[file].evaluation)
await click('重新测评');assert(document.body.textContent.includes('上次结果：'));assert(document.body.textContent.includes('下方保留上次结果'))
await settle(()=>{F.pending.get(id).reject(Error('synthetic failure'));F.pending.delete(id)})
assert(document.body.textContent.includes('本轮测评失败'));assert.equal(JSON.stringify(F.store[file].evaluation),previous);assert.equal(F.timings.at(-1).status,'failed')
await click('重新测评');await settle(()=>{F.pending.get(id).resolve({model:'fixture',evaluation:evalFor('REVIEW')});F.pending.delete(id)})
assert.equal(selected(),id,'selected model remains selected after category changes');assert(document.querySelector('.workspace-filters button[aria-pressed=true]').textContent.includes('人工审核'));assert(F.store[file].evaluatedAt);checks.push('rerun previous state, error retention, saved time and moved classification remain consistent')
assert.equal(F.timings.length,5);assert.equal(F.timings.at(-1).status,'success');assert.equal(F.timings.at(-2).status,'failed');assert(F.timings.slice(-2).every(t=>t.input.fileName===file&&t.input.rerun));checks.push('timers start independently in batches; success stops after persistence; failed and repeated runs stay separate')
// Preserve file-based selection on remount, not a positional ID.
const rememberedFile=file;await unmount();await mount();assert.equal(F.rows.find(r=>r.id===selected()).fileName,rememberedFile);checks.push('selection restores by filename after reload')
const writes=F.requests.filter(r=>r.method==='DELETE').length;await click('清空测评记录');assert.equal(F.requests.filter(r=>r.method==='DELETE').length,writes);await click('取消');assert.equal(F.requests.filter(r=>r.method==='DELETE').length,writes);checks.push('clear requires explicit confirmation')
// With only one item in a queue, its completed rerun should remain selected in its new queue.
F.rows=[row(16)];F.store={'model-16.glb':{fileName:'model-16.glb',modelId:'LOCAL-016',evaluatedAt:'2026-10-21T07:04:16Z',evaluation:evalFor('PASS')}}
await unmount();window.localStorage.removeItem('gen3d-workspace-navigation-v1');await mount();assert.equal(selected(),'LOCAL-016');await click('重新测评');await settle(()=>{F.pending.get('LOCAL-016').resolve({model:'fixture',evaluation:evalFor('REVIEW')});F.pending.delete('LOCAL-016')});assert.equal(selected(),'LOCAL-016');assert(document.querySelector('.workspace-filters button[aria-pressed=true]').textContent.includes('人工审核'));checks.push('last item changing queue stays selected')
const savedBeforeFailure=JSON.stringify(F.store['model-16.glb']);F.failSave=true;await click('重新测评');await settle(()=>{F.pending.get('LOCAL-016').resolve({model:'fixture',evaluation:evalFor('PASS')});F.pending.delete('LOCAL-016')});assert.equal(F.timings.at(-1).status,'failed');assert.equal(JSON.stringify(F.store['model-16.glb']),savedBeforeFailure);F.failSave=false;checks.push('result-save failure is timed as failed and never overwrites the last successful evaluation')
// Current source diagnostics replace old saved audits, but never rewrite the stored AI report on synchronization.
await unmount()
const sourceAudit=(invalid=0)=>({version:'2026-10-28-source-skin-weights-v1',status:'ready',source:'gltf_accessor',meshes:[],vertexCount:10,invalidVertices:invalid,numericalValidity:1-invalid/10,limitations:[]})
const rig={boneCount:2,boundJointCount:2,skinnedMeshCount:1,animationCount:1,clips:[{index:0,name:'fixture clip',duration:1,tracks:1}]}
F.rows=[{...row(16),requiresRigInspection:true}]
const savedSkinEvaluation={...evalFor('PASS'),skinWeightAudit:sourceAudit(10),rig}
F.store={'model-16.glb':{fileName:'model-16.glb',modelId:'LOCAL-016',evaluatedAt:'2026-10-21T07:04:16Z',evaluation:savedSkinEvaluation}}
const beforeSourceSync=JSON.stringify(F.store)
F.resourceScan=async()=>({skinWeightAudit:sourceAudit(),rig})
window.localStorage.removeItem('gen3d-workspace-navigation-v1');await mount();await click('模型信息')
assert(document.body.textContent.includes('数值异常 0 个'));assert(!document.body.textContent.includes('数值异常 10 个'));assert.equal(JSON.stringify(F.store),beforeSourceSync)
F.resourceScan=async()=>{throw Error('synthetic source read failure')};await click('同步');await click('模型信息')
assert(document.body.textContent.includes('当前模型文件读取失败'));assert(!document.body.textContent.includes('数值异常 10 个'));assert.equal(JSON.stringify(F.store),beforeSourceSync)
F.resourceScan=async()=>({skinWeightAudit:sourceAudit(),rig});await click('同步');await click('模型信息')
assert(document.body.textContent.includes('数值异常 0 个'))
await click('重新测评');await settle(()=>{F.pending.get('LOCAL-016').resolve({model:'fixture',evaluation:{...evalFor('PASS'),skinWeightAudit:sourceAudit(10),rig}});F.pending.delete('LOCAL-016')})
await click('模型信息');assert(document.body.textContent.includes('数值异常 10 个'),'successful run diagnostic replaces older manifest scan');assert.equal(F.store['model-16.glb'].evaluation.skinWeightAudit.invalidVertices,10)
// Current file became static; do not revive the earlier saved rig audit after reload.
F.rows=[{...row(16),requiresRigInspection:false}];await click('同步');await click('模型信息');assert(!document.body.textContent.includes('骨骼与蒙皮'));assert(!document.body.textContent.includes('数值异常 10 个'))
delete F.resourceScan
checks.push('fresh source, read failure, new successful run, and static replacement share consistent diagnostics without rewriting saved AI on sync')
await unmount();F.rows=[];F.store={};window.localStorage.removeItem('gen3d-workspace-navigation-v1');await mount();assert.equal(document.querySelectorAll('[data-viewer-url]').length,0);assert(document.body.textContent.includes('导入模型，开始查看'));checks.push('empty library keeps import accessible')
await unmount();assert.equal(F.viewerMounts,F.viewerUnmounts);assert.equal(errors.length,0,errors.join('\n'));console.error=originalError
await fs.writeFile(path.join(output,'interaction-results.json'),JSON.stringify({checks,realNetworkCalls:0,realAiCalls:0,viewerLifecycleBalanced:true},null,2));console.log(JSON.stringify({checks,realNetworkCalls:0,realAiCalls:0},null,2))
