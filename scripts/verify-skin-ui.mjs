import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'vite'
import react from '@vitejs/plugin-react'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'.verification/skin-review-20261028/ui-fixture')
const target=path.join(root,'src/App.tsx').replaceAll('\\','/')
const mocks={
 'virtual:local-control':'export function startLocalTiming(){throw Error("NO TIMING")} ',
 './aiGalleryJudge':'export function runAiGalleryJudge(){throw Error("NO AI")} ',
 './agentApi':'export function agentFetch(){throw Error("NO NETWORK")};export function agentUrl(p){return p};export function readAgentHealth(){throw Error("NO HEALTH")};export function hasOwnEvaluationProxy(){return false}',
 './ModelThumbnail':`import React from 'react';export function ModelThumbnail(){return React.createElement('span',null,'thumbnail')}`,
 './modelEvidenceRenderer':'export function cancelPendingPreviewRenders(){};export function inspectModelResources(){throw Error("NO RENDER")} ',
 './ModelViewer':`import React from 'react';export function ModelPreview(){return React.createElement('div',{'data-fixture-viewer':true},'3D')}`,
}
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'isolated-rig-ui',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/').includes('/src/')&&mocks[source])return '\0rig-ui:'+source},load(id){if(id.startsWith('\0rig-ui:'))return mocks[id.slice('\0rig-ui:'.length)]},transform(code,id){const p=id.replaceAll('\\','/');if(p.endsWith('/src/skinWeightPolicy.ts'))return code.replace('export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = undefined',"export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = {metric:'numerical_validity',minimum:.9,confirmed:true}");if(p!==target)return;code=code.replaceAll('\r\n','\n');const replacements=[['useState<RatingRow[]>([])','useState<RatingRow[]>(globalThis.__rigUi.rows)'],['useState(false)\n  const [manifestState','useState(true)\n  const [manifestState'],["useState<'loading' | 'ready' | 'error'>('loading')","useState<'loading' | 'ready' | 'error'>('ready')"],['useState<QueueKey>(initialNavigation.queue)','useState<QueueKey>(globalThis.__rigUi.queue)'],['useState(initialNavigation.file)','useState(globalThis.__rigUi.file)'],['useState<Record<string, AiJudgeState>>({})','useState<Record<string, AiJudgeState>>(globalThis.__rigUi.judges)'],["useState<DetailTab>(hasAiEvaluation ? issueCount ? 'evidence' : 'scores' : 'model')","useState<DetailTab>(globalThis.__rigUi.tab)"]];for(const [a,b]of replacements){assert(code.includes(a),a);code=code.replace(a,b)}return code}},react()],build:{ssr:target,outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'app.mjs'}}}})
const {default:App}=await import(pathToFileURL(path.join(out,'app.mjs')).href)
const records=Object.values(JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8')))
const clean=structuredClone(records.find(r=>r.evaluation.policyDecision.findings.length===0&&r.evaluation.appealScore>=.9))
clean.modelId='RIG-UI';clean.fileName='rig-fixture.glb';clean.evaluation.skinWeightAudit={version:'2026-10-28-source-skin-weights-v1',status:'ready',source:'gltf_accessor',meshes:[],vertexCount:10,invalidVertices:10,numericalValidity:0,limitations:[]}
clean.evaluation.rig={boneCount:2,boundJointCount:2,skinnedMeshCount:1,animationCount:1,clips:[{index:0,name:'Motion',duration:1,tracks:1}]}
const row={id:clean.modelId,fileName:clean.fileName,modelUrl:'/models/rig-fixture.glb',prompt:'Rig fixture',visual:'prop',meshCount:1,triangleCount:5000,textureCount:1}
const set=(queue,tab)=>{globalThis.__rigUi={rows:[row],judges:{[row.id]:{status:'ready',evaluation:clean.evaluation,model:'fixture'}},queue,file:row.fileName,tab}}
let calls=0;const originalFetch=globalThis.fetch;globalThis.fetch=()=>{calls++;throw Error('Network disabled')}
try{
 const before=JSON.stringify(clean)
 set('review','scores');let html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="REVIEW"'));assert(html.includes('蒙皮检查不合格'));assert(html.includes('仅降一级至人工审核'));assert(!html.includes('data-classification="PASS"'));assert.equal((html.match(/data-fixture-viewer/g)??[]).length,1)
 set('review','model');html=renderToStaticMarkup(createElement(App));assert(html.includes('骨骼与蒙皮'));assert(html.includes('Motion'));assert(html.includes('数值有效率'));assert(html.includes('蒙皮判定：不合格'))
 clean.evaluation.appealScore=.86;set('rejected','scores');html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="REJECT"'));assert(html.includes('仅降一级至拒绝'))
 clean.evaluation.skinWeightAudit.numericalValidity=1;clean.evaluation.skinWeightAudit.invalidVertices=0;set('review','scores');html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="REVIEW"'));assert(!html.includes('蒙皮检查不合格'))
 clean.evaluation.skinWeightAudit=JSON.parse(before).evaluation.skinWeightAudit;clean.evaluation.appealScore=JSON.parse(before).evaluation.appealScore;assert.deepEqual(clean,JSON.parse(before))
 // Reproduce old AI report + newly read local weights: panel, counts, queue and summary must agree.
 const savedAudit=clean.evaluation.skinWeightAudit
 delete clean.evaluation.skinWeightAudit
 row.rig=clean.evaluation.rig;row.skinWeightAudit=savedAudit
 set('review','scores');html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="REVIEW"'),'current local bad weights must drive queue without AI rerun');assert(html.includes('蒙皮检查不合格'))
 set('review','model');html=renderToStaticMarkup(createElement(App));assert(html.includes('蒙皮判定：不合格'))
 clean.evaluation.skinWeightAudit=savedAudit
 row.skinWeightAudit={...savedAudit,invalidVertices:0,numericalValidity:1}
 set('passed','scores');html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="PASS"'),'fresh local good weights supersede old bad audit');assert(!html.includes('蒙皮检查不合格'))
 row.skinWeightAudit={...savedAudit,status:'unavailable',source:'unknown',numericalValidity:null,error:'current source audit failed'}
 set('passed','model');html=renderToStaticMarkup(createElement(App));assert(html.includes('data-classification="PASS"'));assert(html.includes('current source audit failed'));assert(!html.includes('蒙皮判定：不合格'));assert(!html.includes('Motion'));assert(!html.includes('根骨骼'))
 delete row.rig;delete row.skinWeightAudit;assert.deepEqual(clean,JSON.parse(before))
 assert.equal(calls,0)
}finally{globalThis.fetch=originalFetch}
const result={checks:['actual App final queue/card use one-way skin result','score reason identifies skin downgrade','model information shows rig/source data without new category','good skin does not upgrade visual review','fresh source overrides old/missing saved audit consistently in panel, queue and reason','one viewer, no inference, no persistence'],testOnlyThreshold:.9,productionPolicyUnchanged:true,networkCalls:calls,gpuTest:false}
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(result,null,2));console.log(result)
