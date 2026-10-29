import {build} from 'vite'
import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const output=path.resolve(root,'../rules-v2-20261019/pipeline-test')
await fs.mkdir(output,{recursive:true})
const entry=path.join(output,'entry.mjs')
await fs.writeFile(entry,`export {runFocusedReview} from ${JSON.stringify(path.join(root,'src/focusedReviewClient.ts').replaceAll('\\','/'))};export {runAutonomousReview} from ${JSON.stringify(path.join(root,'src/autonomousReviewClient.ts').replaceAll('\\','/'))};`)
const renderer=`export async function createIssueEvidenceImages(url,visual,issues){return issues.map(i=>({...i,screenshot:globalThis.__policyTestShot}))}export async function createComputedInspectionImages(url,visual,targets){return targets}export async function relightInspectionImages(url,shots){return shots}export async function inspectModelResources(){return{textureCount:1}}export async function createAdjustedInspectionImages(){throw new Error('Unexpected camera move in fixture')}`
const visibility=`export async function acquireInspectionVisibility(targets){return targets.map(t=>({...t,visibilityReview:{status:'sufficient',steps:[],goal:t.region,stopReason:'fixture checked'}}))}`
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'offline-policy-boundaries',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/').includes('/src/')){if(source==='./modelEvidenceRenderer')return '\0renderer';if(source==='./agentApi')return '\0agent';if(source==='./visibilityClient')return '\0visibility'}},load(id){if(id==='\0renderer')return renderer;if(id==='\0agent')return `export async function agentFetch(url,init){return globalThis.__policyTestRequest(url,JSON.parse(init.body))}`;if(id==='\0visibility')return visibility}}],build:{ssr:entry,outDir:output,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'pipeline.mjs'}}}})
const {runFocusedReview,runAutonomousReview}=await import(pathToFileURL(path.join(output,'pipeline.mjs')).href)
globalThis.window={setTimeout};globalThis.fetch=()=>{throw new Error('Network prohibited')}
const shot=globalThis.__policyTestShot={status:'ready',detail:'fixture-detail',baseColor:'fixture-color',geometry:'fixture-geometry',note:'',camera:{position:[0,0,3],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:1,near:.001,far:100}}
const candidate={id:'opening-back-0',kind:'large_opening',view:'back',bounds:{x:.4,y:.2,width:.2,height:.5},anchors:[{point:[.1,0,0],screen:[.4,.5],mesh:'mesh'}],reason:'geometry candidate',normalizedImageArea:.1,shareOfFilledSilhouette:.15}
const context={version:'2026-10-21-material-appeal-policy-v4.1',asset:{triangleCount:5000,meshCount:1,textureCount:1,profile:'low_poly'},geometry:{status:'ready',triangleCount:5000,meshCount:1,skinnedMeshCount:0,profile:'low_poly',candidates:[candidate],boundaryStats:{openEdges:50,nonManifoldEdges:0,components:2,skippedLargeMeshes:false},checkedViews:['back']}}
const scoreBase={summary:'open object',designIntent:'open arch per reference',materialStyle:'simplified',dimensions:{contour:.9,shape:.9,surface:.9,material:.9,multiview:.9},findings:[],retentionProbability:.92,appealScore:.9,decisionConfidence:.9}
let calls=[];let candidateStatus='intentional_design';let failLocal=false
const response=result=>Response.json({ok:true,result,model:'fixture',reference:{status:'available'}})
globalThis.__policyTestRequest=async(url,body)=>{calls.push(body);assert.deepEqual(body.policyContext,context)
 if(body.stage==='focused_plan')return response({summary:'full object seen',faceAssessment:{status:'absent',reason:'no face'},targets:[],globalFindings:[]})
 if(body.stage==='plan')return response({targets:[]})
 if(body.stage==='observe')return response({analysis:'boundary checked',nextView:undefined})
 if(body.stage==='conclude')return response(scoreBase)
 if(body.stage==='focused_observe')return response({analysis:'boundary checked',nextView:[],findings:[]})
 if(body.stage==='efficient_observe'){
  if(failLocal)return Response.json({ok:false,error:'simulated unresolved validation'},{status:500})
  const frame=body.frames[0];return response({analysis:'edge checked; opening allowed by design',outcome:'initial',coverage:[{slot:'other',partId:'rim',part:'rim',state:'visible',evidence:'clear',frameId:frame.id}],qualityChecks:[{partId:'rim',part:'rim boundary',appearance:'intact',correspondence:'same geometry',limitation:''}],findings:[],retractions:[],nextView:[],supplement:'none',followup:{kind:'none',question:'',impact:'not_applicable',expectedReveal:''}})
 }
 if(body.stage==='score')return response({...scoreBase,materialAssessment:{designSupported:true,reason:'design'},findingAssessments:[],coverageAssessments:body.traces.map(t=>({targetId:t.targetId,state:t.status==='completed'?'sufficient':'technical_failure',observed:t.status==='completed'?'readable':'no final check',missing:t.status==='completed'?'':'failed step',reason:'fixture evidence'})),candidateAssessments:[{candidateId:candidate.id,status:candidateStatus,findingIds:[],reason:candidateStatus==='intentional_design'?'reference supports open arch':'design unresolved'}],cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}})
 throw new Error('Unexpected stage '+body.stage)
}
const input={id:'synthetic-any-id',prompt:'unknown object',fileName:'fixture.glb',visual:'prop',modelUrl:'fixture',textureCount:1,policyContext:context,reviewStrategy:'efficient'}
for(const strategy of ['efficient','focused','full']){
 calls=[];const result=strategy==='full'?await runAutonomousReview({...input,reviewStrategy:strategy},{front:'front',back:'back'}):await runFocusedReview({...input,reviewStrategy:strategy},{front:'front',back:'back'},{front:shot,back:shot});assert.equal(result.evaluation.policyDecision.decision,'PASS');assert.equal(result.evaluation.retentionProbability,.92);assert(calls.some(b=>b.target?.id==='geometry-'+candidate.id||b.frames?.some(f=>f.targetId==='geometry-'+candidate.id)));assert.equal(result.evaluation.rulesVersion,context.version);console.log('PASS pipeline:',strategy,'geometry target, context and final decision')
}
candidateStatus='unresolved';let result=await runFocusedReview(input,{front:'front',back:'back'},{front:shot,back:shot});assert.equal(result.evaluation.eligibilityDecision,'PASS');candidateStatus='intentional_design';failLocal=true;result=await runFocusedReview(input,{front:'front',back:'back'},{front:shot,back:shot});assert.equal(result.evaluation.eligibilityDecision,'PASS');assert.equal(result.evaluation.policyDecision.technicalErrors.length,1)
console.log('PASS scope-only unresolved candidate/failed local check does not downgrade seen global quality')
