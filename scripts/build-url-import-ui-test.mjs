import { build } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.resolve(root, '../url-import-20261016/ui-build')
const fixtureId = '\0batch-evaluation-fixture'
const previewId = '\0batch-preview-fixture'
const rendererId = '\0batch-renderer-fixture'
const judgeFixture = `
import { evaluateGalleryCandidate } from ${JSON.stringify(path.join(root,'src/galleryEvaluation.ts').replaceAll('\\','/'))};
import { analyzeModel } from ${JSON.stringify(path.join(root,'src/modelAnalysis.ts').replaceAll('\\','/'))};
const row = id => ({id,prompt:'Fixture '+id,visual:'prop',modelUrl:'/models/'+id+'.glb',fileName:id+'.glb',meshCount:1,triangleCount:1200,textureCount:1,materialCount:1,uvMeshCount:1,frontYaw:0});
const fixture = window.__batchFixture = { started:[], calls:[], pending:new Map(), saveCalls:[], savePending:new Map(), failSave:new Set(), businessFailSave:new Set(), heldSaves:new Set(), rows:[], store:{}, importCalls:[], importPending:new Map(), holdImports:false, failImports:new Set() };
function evaluation(id){ const r=row(id); return evaluateGalleryCandidate({prompt:r.prompt,visual:r.visual,fileName:r.fileName,inspection:analyzeModel({fileName:r.fileName,meshes:[{triangleCount:1200,hasUv:true,materialCount:1}],textures:1,bones:0,animations:0})}) }

fixture.resolve = id => {const p=fixture.pending.get(id);if(!p)throw new Error('No pending model '+id);fixture.pending.delete(id);p.resolve({evaluation:evaluation(id),model:'synthetic-judge'})};
fixture.reject = id => {const p=fixture.pending.get(id);if(!p)throw new Error('No pending model '+id);fixture.pending.delete(id);p.reject(new Error('synthetic evaluation failure '+id))};
fixture.progress = (id,message) => fixture.pending.get(id).onProgress(message);
fixture.releaseSave = id => {const finish=fixture.savePending.get(id);if(!finish)throw new Error('No pending save '+id);fixture.savePending.delete(id);fixture.heldSaves.delete(id);finish()};
fixture.snapshot = () => ({started:[...fixture.started],saveCalls:[...fixture.saveCalls],pending:[...fixture.pending.keys()],savePending:[...fixture.savePending.keys()],saved:Object.keys(fixture.store)});
fixture.releaseImport = id => { const finish=fixture.importPending.get(id);if(!finish)throw new Error('No pending import '+id);fixture.importPending.delete(id);finish() };
const originalFetch = window.fetch.bind(window);
window.fetch = async (url,init={}) => {
 const resolved=new URL(typeof url==='string'?url:url.url||String(url),location.href);
 if(resolved.hostname!=='127.0.0.1')return originalFetch(url,init);
 if(resolved.pathname==='/health')return Response.json({ok:true,service:'gen3d-local-agent',version:'1.2.0',aiProxyUrl:'https://garden.tripolabs.com/seed/gen3d-eval-control/api/comet',aiProxyAuth:'garden-login'});
 if(resolved.pathname==='/models/manifest.json')return Response.json(fixture.rows);
 if(resolved.pathname==='/api/tripo/import'){
  const body=JSON.parse(init.body);fixture.importCalls.push(body);
  const finish=()=>{
   if(fixture.failImports.has(body.projectId))return Response.json({ok:false,error:'synthetic import failure'},{status:500});
   const already=fixture.rows.some(x=>x.id===body.projectId);
   if(!already)fixture.rows.push(row(body.projectId));
   return Response.json({ok:true,alreadyImported:already,fileName:body.projectId+'.glb',inputImageStatus:'ready',inputImageCount:1});
  };
  if(fixture.holdImports)return new Promise(resolve=>fixture.importPending.set(body.projectId,()=>resolve(finish())));
  return finish();
 }
 if(resolved.pathname==='/api/evaluations'){
  if(init.method==='POST'){
   const body=JSON.parse(init.body);fixture.saveCalls.push(body.modelId);
   if(fixture.failSave.has(body.modelId))return Response.json({ok:false,error:'synthetic disk failure'},{status:500});
   if(fixture.businessFailSave.has(body.modelId))return Response.json({ok:false,error:'synthetic business save failure'});
   const finish=()=>{fixture.store[body.fileName]=body;return Response.json({ok:true})};
   if(fixture.heldSaves.has(body.modelId))return new Promise(resolve=>fixture.savePending.set(body.modelId,()=>resolve(finish())));
   return finish();
  }
  if(init.method==='DELETE'){fixture.store={};return Response.json({ok:true,count:0})}
  return Response.json({ok:true,revision:'fixture-revision',evaluations:fixture.store,count:Object.keys(fixture.store).length});
 }
 throw new Error('Unexpected fixture API '+resolved.pathname);
};
export function runAiGalleryJudge(input){fixture.started.push(input.id);fixture.calls.push({id:input.id,judgeModel:input.judgeModel,reviewStrategy:input.reviewStrategy});input.onProgress('模拟任务 '+input.id);return new Promise((resolve,reject)=>fixture.pending.set(input.id,{resolve,reject,onProgress:input.onProgress}))}
`
await build({root,configFile:false,base:'./',publicDir:false,plugins:[{
 name:'test-only-url-import-fixtures',enforce:'pre',
 resolveId(source,importer){
  if(importer?.replaceAll('\\','/').endsWith('/src/App.tsx')){
   if(source==='./aiGalleryJudge')return fixtureId
   if(source==='./ModelViewer')return previewId
   if(source==='./modelEvidenceRenderer')return rendererId
  }
 },
 load(id){
  if(id===fixtureId)return judgeFixture
  if(id===previewId)return 'export function ModelPreview(){ return null }'
  if(id===rendererId)return 'export function cancelPendingPreviewRenders(){}; export async function inspectModelResources(){return {meshCount:1,triangleCount:1200,textureCount:1,materialCount:1,uvMeshCount:1}}'
 },
},react()],build:{outDir:output,emptyOutDir:true}})
for(const name of ['favicon.svg','icons.svg'])await fs.copyFile(path.join(root,'public',name),path.join(output,name))
console.log('Built test-only URL import App; network/import/evaluation use fixtures:',output)
