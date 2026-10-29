import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {build} from 'vite'
import react from '@vitejs/plugin-react'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),output=path.join(root,'.verification','workspace-ssr'),target=path.join(root,'src/App.tsx').replaceAll('\\','/')
const mocks={
 'virtual:local-control':'export function startLocalTiming(){throw Error("NO TIMING DURING RESULT VIEW")}',
 './aiGalleryJudge':'export function runAiGalleryJudge(){throw Error("NO INFERENCE")}',
 './agentApi':'export function agentFetch(){throw Error("NO REQUEST")};export function agentUrl(p){return p};export function readAgentHealth(){throw Error("NO HEALTH REQUEST")};export function hasOwnEvaluationProxy(){return false}',
 './ModelThumbnail':`import React from 'react';export function ModelThumbnail({cacheKey,url,paused}){return React.createElement('span',{className:'model-row-thumbnail','data-thumbnail-key':cacheKey,'data-thumbnail-url':url,'data-thumbnail-paused':String(paused)})}`,
 './modelEvidenceRenderer':'export function cancelPendingPreviewRenders(){};export function inspectModelResources(){throw Error("NO RENDER")}',
 './ModelViewer':`import React from 'react';export function ModelPreview({url}){return React.createElement('div',{'data-viewer-url':url,className:'fixture-static-3d'},'3D viewport fixture')}`,
}
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'workspace-state-only',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/').includes('/src/')&&mocks[source])return '\0workspace-ssr:'+source},load(id){if(id.startsWith('\0workspace-ssr:'))return mocks[id.slice('\0workspace-ssr:'.length)]},transform(code,id){if(id.replaceAll('\\','/')!==target)return;code=code.replaceAll('\r\n','\n');const replacements=[['useState<RatingRow[]>([])','useState<RatingRow[]>(globalThis.__workspaceSsr.rows)'],['useState(false)\n  const [manifestState','useState(true)\n  const [manifestState'],["useState<'loading' | 'ready' | 'error'>('loading')","useState<'loading' | 'ready' | 'error'>('ready')"],['useState<QueueKey>(initialNavigation.queue)','useState<QueueKey>(globalThis.__workspaceSsr.queue)'],['useState(initialNavigation.file)','useState(globalThis.__workspaceSsr.file)'],['useState(1)','useState(globalThis.__workspaceSsr.page)'],['useState<Record<string, AiJudgeState>>({})','useState<Record<string, AiJudgeState>>(globalThis.__workspaceSsr.judges)']];for(const[a,b]of replacements){assert(code.includes(a),a);code=code.replace(a,b)}return code}},react()],build:{ssr:target,outDir:output,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'app.mjs'}}}})
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {default:App}=await import(pathToFileURL(path.join(output,'app.mjs')).href)
const {classifyAsIs}=await import('../src/asIsClassification.ts')
const {inspectMaterialFile}=await import('../materialResourceFiles.ts')
const assetRoot=process.env.GEN3D_TEST_ASSET_ROOT||path.join(root,'public/models')
const records=Object.values(JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8'))).sort((a,b)=>a.modelId.localeCompare(b.modelId))
const rows=records.map(r=>({id:r.modelId,fileName:r.fileName,modelUrl:r.modelUrl,prompt:r.prompt,visual:r.visual,meshCount:r.evaluation.policyDecision.context.asset.meshCount,triangleCount:r.evaluation.policyDecision.context.asset.triangleCount,textureCount:r.evaluation.policyDecision.context.asset.textureCount,materialResources:inspectMaterialFile(path.join(assetRoot,r.fileName),assetRoot)}))
const judges=Object.fromEntries(records.map(r=>[r.modelId,{status:'ready',evaluation:r.evaluation,model:r.judgeModel,evaluatedAt:r.evaluatedAt}]))
const decisions=Object.fromEntries(records.map(r=>[r.modelId,classifyAsIs(r.evaluation,rows.find(row=>row.id===r.modelId).materialResources).decision]))
let requestCalls=0;globalThis.fetch=()=>{requestCalls++;throw Error('NETWORK FORBIDDEN')}
const queues={rejected:'REJECT',review:'REVIEW',passed:'PASS'},summary=[]
for(const[queue,decision]of Object.entries(queues)){
 const expected=rows.filter(r=>decisions[r.id]===decision)
 if(queue==='review')expected.sort((a,b)=>judges[b.id].evaluation.appealScore-judges[a.id].evaluation.appealScore)
 const listed=[]
 for(let page=1;page<=Math.max(1,Math.ceil(expected.length/12));page++){
  const pageRows=expected.slice((page-1)*12,page*12)
  globalThis.__workspaceSsr={rows,judges,queue,page,file:''}
  const html=renderToStaticMarkup(createElement(App))
  const list=[...html.matchAll(/data-list-model-id="([^"]+)"/g)].map(m=>m[1]);assert.deepEqual(list,pageRows.map(r=>r.id));listed.push(...list)
  const cards=[...html.matchAll(/data-model-id="([^"]+)" data-classification="([^"]+)"/g)].map(m=>[m[1],m[2]])
  assert.equal(cards.length,pageRows.length?1:0);if(cards.length)assert.deepEqual(cards[0],[pageRows[0].id,decision])
  assert.equal((html.match(/data-viewer-url=/g)||[]).length,cards.length)
  assert(!html.includes('metric-strip'));assert(!html.includes('classification-notice'));assert(!html.includes('限次测评'));assert(!html.includes('AI 原始评测数据'));assert(!html.includes('原始数据 JSON'))
  assert(!html.includes('id="tripo-project-ids"'));assert(!html.includes('校准案例'))
  if(cards.length){assert(html.indexOf('workspace-verdict')<html.indexOf('data-viewer-url='));assert(html.includes('最近测评'))}
  if(page===1)await fs.writeFile(path.join(output,queue+'.html'),html.replace(/data:image\/[^\s"<>]+/g,'[saved-image]'))
 }
 assert.deepEqual(listed,expected.map(r=>r.id))
 // Every result is selectable with its unchanged decision, not just first row on page.
 for(const row of expected){globalThis.__workspaceSsr={rows,judges,queue,page:1,file:row.fileName};const html=renderToStaticMarkup(createElement(App));assert(html.includes(`data-model-id="${row.id}" data-classification="${decision}"`));assert.equal((html.match(/data-viewer-url=/g)||[]).length,1)}
 summary.push({queue,count:expected.length})
}
assert.equal(requestCalls,0)
await fs.writeFile(path.join(output,'summary.json'),JSON.stringify({summary,allRecordsSelected:records.length,oneViewer:true,resultsUnchanged:true,aiCalls:0,networkCalls:0},null,2))
console.log({summary,allRecordsSelected:records.length,oneViewer:true,resultsUnchanged:true,aiCalls:0})
