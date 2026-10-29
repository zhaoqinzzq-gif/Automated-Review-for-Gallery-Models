import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'rolldown'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'.verification/skin-review-20261028/admission-fixture')
await fs.mkdir(out,{recursive:true})
const policySourceBefore=await fs.readFile(path.join(root,'src/skinWeightPolicy.ts'),'utf8')
const normal=path.join(out,'normal.mjs'),enabled=path.join(out,'enabled-for-tests.mjs')
for(const [file,active]of [[normal,false],[enabled,true]])await build({input:path.join(root,'src/postScreening.ts'),platform:'node',plugins:[{name:'test-only-explicit-threshold',transform(code,id){if(active&&id.replaceAll('\\','/').endsWith('/src/skinWeightPolicy.ts')){const from='export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = undefined';assert(code.includes(from));return code.replace(from,"export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = {metric:'numerical_validity',minimum:.9,confirmed:true}")}}}],output:{file,format:'esm',codeSplitting:false}})
const off=await import(pathToFileURL(normal).href),on=await import(pathToFileURL(enabled).href)
const source=Object.values(JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8')))
const groups={PASS:[],REVIEW:[],REJECT:[]};for(const r of source)groups[off.applyPostScreening(r.evaluation)].push(r)
const audit=invalid=>({version:'2026-10-28-source-skin-weights-v1',status:'ready',source:'gltf_accessor',meshes:[],vertexCount:10,invalidVertices:invalid,numericalValidity:1-invalid/10,limitations:[]})
const checks=[]
for(const base of Object.keys(groups)){
 assert(groups[base].length>0)
 const original=groups[base][0].evaluation
 for(const [state,diag,expected]of [
  ['good',audit(0),base],['bad',audit(10),base==='PASS'?'REVIEW':'REJECT'],
  ['exact threshold',audit(1),base],['not checked',undefined,base],
  ['not applicable',{...audit(0),status:'not_applicable',numericalValidity:null},base],
  ['read failure',{...audit(0),status:'unavailable',numericalValidity:null},base],
 ]){
  const e=structuredClone(original);e.skinWeightAudit=diag;const before=JSON.stringify(e)
  assert.equal(off.applyPostScreening(e),base,'Unconfigured policy changes no saved display')
  assert.equal(on.applyPostScreening(e),expected)
  assert.equal(on.applyPostScreening(e),expected,'Repeated rendering must not downgrade again')
  assert.equal(JSON.stringify(e),before,'Never mutate raw stored evaluation')
  if(expected!==base)assert.match(on.postScreeningReason(e,expected),/仅降一级/)
  checks.push({base,skin:state,expected})
 }
}
// The same fresh local source diagnostic must drive the final queue and the details panel.
const goodAudit=audit(0),badAudit=audit(10)
const freshCases=[]
for(const base of Object.keys(groups)){
 const e=structuredClone(groups[base][0].evaluation),before=JSON.stringify(e)
 const badExpected=base==='PASS'?'REVIEW':'REJECT'
 assert.equal(on.applyPostScreening(e,undefined,e.hasTexture,undefined,badAudit),badExpected,'Fresh bad audit must apply to old AI records without rerunning AI')
 e.skinWeightAudit=badAudit
 assert.equal(on.applyPostScreening(e,undefined,e.hasTexture,undefined,goodAudit),base,'Fresh good source must supersede stale bad saved audit, never upgrade the visual verdict')
 e.skinWeightAudit=goodAudit
 assert.equal(on.applyPostScreening(e,undefined,e.hasTexture,undefined,badAudit),badExpected,'Fresh bad source must supersede stale good saved audit')
 if(base!=='REJECT')assert.match(on.postScreeningReason(e,badExpected,undefined,e.hasTexture,undefined,badAudit),/蒙皮检查不合格/)
 e.skinWeightAudit=badAudit
 const failed={...goodAudit,status:'unavailable',numericalValidity:null,error:'current read failed'}
 assert.equal(on.applyPostScreening(e,undefined,e.hasTexture,undefined,failed),base,'Fresh read failure must not fall back to a stale saved bad verdict')
 delete e.skinWeightAudit;assert.equal(JSON.stringify(e),before,'Fresh audit selection must not mutate saved AI results')
 freshCases.push({base,freshBad:badExpected,freshGood:base,failedFreshRead:base})
}
const totals=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]))
assert.deepEqual(totals,{PASS:38,REVIEW:32,REJECT:14})
assert.equal(await fs.readFile(path.join(root,'src/skinWeightPolicy.ts'),'utf8'),policySourceBefore)
const result={checks,freshCases,existing84Classifications:totals,sourceWritten:false,testPolicyOnly:true,activeProductionPolicy:'unconfigured',realAiCalls:0,browserUsed:false}
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(result,null,2));console.log(result)
