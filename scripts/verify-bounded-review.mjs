import {build} from 'vite'
import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'.verification','bounded-pipeline')
await fs.mkdir(out,{recursive:true})
const entry=path.join(out,'entry.mjs')
await fs.writeFile(entry,`export {runBoundedReview} from ${JSON.stringify(path.join(root,'src/boundedReviewClient.ts').replaceAll('\\','/'))};export {assessmentPolicyVersion} from ${JSON.stringify(path.join(root,'src/assessmentPolicy.ts').replaceAll('\\','/'))};`)
const renderer=`export async function createIssueEvidenceImages(url,visual,issues){return issues.map(i=>({...i,screenshot:globalThis.__bounded.shot}))}export async function createComputedInspectionImages(url,visual,targets){return targets}export async function relightInspectionImages(url,shots){return shots.map(s=>({...s,detail:s.detail+'-light'}))}export async function createAdjustedInspectionImages(url,targets){return targets.map(t=>({...t,alternateScreenshot:{...globalThis.__bounded.shot,detail:'changed-'+(++globalThis.__bounded.moves)}}))}`
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'bounded-offline',enforce:'pre',resolveId(source,importer){if(importer?.replaceAll('\\','/').includes('/src/')){if(source==='./modelEvidenceRenderer')return '\0renderer';if(source==='./agentApi')return '\0agent'}},load(id){if(id==='\0renderer')return renderer;if(id==='\0agent')return `export async function agentFetch(url,init){return globalThis.__bounded.request(url,JSON.parse(init.body))}`}}],build:{ssr:entry,outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'run.mjs'}}}})
const {runBoundedReview,assessmentPolicyVersion}=await import(pathToFileURL(path.join(out,'run.mjs')).href)
globalThis.fetch=()=>{throw Error('REAL NETWORK FORBIDDEN')}
const shot={status:'ready',detail:'fixture',baseColor:'color',geometry:'geometry',note:'',camera:{position:[0,0,3],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:1,near:.001,far:100}}
const score={summary:'seen areas judged',designIntent:'fixture',materialStyle:'simplified',dimensions:{contour:.9,shape:.9,surface:.9,material:.9,multiview:.9},findings:[],retentionProbability:.92,decisionConfidence:.8}
const candidate=i=>({id:'boundary-0-'+i,kind:'large_opening',source:'topology_boundary',view:'front',bounds:{x:.3,y:.3,width:.3,height:.3},anchors:[{point:[0,.1,0],screen:[.4,.4],mesh:'m'}],reason:'boundary',center:[0,0,0],radius:.2})
async function run({openings=2,followup=true,failOpening=false,failNormal=false,noView=false,corruptOpening=false,failScore=false,bareResource=false,baseValue=.95,dimensionValues=null,globalBlur=false,missingFormula=false,outlineState=null,outlineMove=false}={}){
 const calls=[],candidates=Array.from({length:openings},(_,i)=>candidate(i))
 const fixture=globalThis.__bounded={shot,moves:0,request:async(url,b)=>{
  assert.equal(url,'/api/inspect-asset');assert.equal(b.boundedReview,'2026-10-21-bounded-v1');calls.push(b)
  const response=result=>Response.json({ok:true,result,model:'fixture',reference:{status:'unavailable'}})
  if(b.stage==='focused_plan')return response({summary:'global quality observed',faceAssessment:{status:'absent',reason:'prop'},targets:Array.from({length:4},(_,i)=>({kind:'other',inspectionClass:'functional',applicability:'visible',region:'ordinary'+i,rationale:'functional area',locations:[{view:'front',x:.2,y:.2,width:.3,height:.3}]})),outlineObservations:outlineState?[{groupId:'outline-1',region:'下巴边缘',status:outlineState,category:'texture_misalignment',evidence:[{frameId:'global-front',channel:'detail',observation:'重复边界迹象'}],reason:'仅已有图的附带观察'}]:[],globalFindings:globalBlur?[{view:'front',status:'confirmed',region:'front material',summary:'visible blur',evidence:'colour details visibly smeared',category:'texture_blur',dimension:'material',impact:'minor',bounds:[]}]:[]})
  if(b.stage==='efficient_observe'){
   const opening=Boolean(b.target.geometryCandidateId)
   if(opening&&failOpening)throw Error('synthetic network failure')
   if(!opening&&failNormal)return Response.json({ok:false,error:'synthetic provider failure'},{status:500})
   if(opening&&corruptOpening)return response({not_valid:true})
   const f=b.frames[0],more=followup&&b.remaining>0
   return response({outlineObservations:[],followupPurpose:outlineMove?'outline_only':more?'independent_issue':'none',analysis:'looked at visible boundary',outcome:b.history.length?'improved':'initial',coverage:[{partId:'visible',slot:'other',part:'visible surface',state:'visible',evidence:'continuous',frameId:f.id},...(noView?[{partId:'hidden',slot:'other',part:'hidden side',state:'occluded',evidence:'out of view',frameId:f.id}]:[])],qualityChecks:[{partId:'visible',part:'visible surface',appearance:'intact',correspondence:'matching',limitation:noView?'hidden side not shown':''}],findings:[],retractions:[],nextView:more?[{sourceFrame:f.id,yaw:20,pitch:0,focusX:.5,focusY:.5,zoom:1.1,reason:'reveal side'}]:[],supplement:'none',followup:{kind:more?'important_ambiguity':'none',question:more?'surface junction':'',impact:more?'moderate':'not_applicable',expectedReveal:more?'side edge':''}})
  }
  if(b.stage==='score'){
   assert.equal(b.appealFormulaVersion,'2026-11-06-evidence-appeal-v6')
   if(failScore)throw Error('score failed')
   if(missingFormula)return response(score)
   return response({...score,dimensions:dimensionValues??Object.fromEntries(Object.keys(score.dimensions).map(key=>[key,baseValue])),appealPenaltyFacts:b.findings.map(f=>({findingId:f.findingId,kind:f.outlineGroupId?'texture_misalignment':'texture_blur',reason:'confirmed visual evidence',frameId:f.frameId})),materialAssessment:{designSupported:true,reason:'visible style'},findingAssessments:b.findings.map(f=>({findingId:f.findingId,groupId:f.findingId,disposition:f.outlineGroupId?'defect':'acceptable_cosmetic',importance:'secondary',impact:f.outlineGroupId?'repair':'cosmetic',display:'presentation',confidence:.9,reason:'minor visible cosmetic blur'})),coverageAssessments:b.traces.map(t=>({targetId:t.targetId,state:t.status==='error'?'technical_failure':noView?'decisive_gap':'sufficient',observed:t.steps.length?'visible surfaces':'no observation',missing:t.status==='error'||noView?'not seen':'',reason:'scope only'})),candidateAssessments:candidates.map(c=>({candidateId:c.id,status:failOpening||corruptOpening||noView?'unresolved':'intentional_design',findingIds:[],reason:'only seen data'})),cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}})
  }
  throw Error('unexpected '+b.stage)
 }}
 const context={version:assessmentPolicyVersion,asset:{triangleCount:5000,meshCount:1,textureCount:1,profile:'low_poly'},geometry:{status:'ready',triangleCount:5000,meshCount:1,skinnedMeshCount:0,profile:'low_poly',candidates,boundaryStats:{openEdges:8,nonManifoldEdges:0,components:2,skippedLargeMeshes:false},checkedViews:[]}}
 context.materialResources={version:'2026-10-21-material-resources-v1',format:'glb',status:'ready',surfaceCount:1,colorTextureCount:1,texturedSurfaces:1,explicitColorSurfaces:0,vertexColorSurfaces:0,uncoloredSurfaces:0,undefinedColorSurfaces:0,brokenColorSurfaces:0,missingUvSurfaces:0,unresolvedReferences:0}
 if(bareResource)context.materialResources={version:'2026-10-21-material-resources-v1',format:'glb',status:'ready',surfaceCount:1,materialCount:0,imageCount:0,declaredTextureCount:0,colorTextureCount:0,auxiliaryTextureCount:0,brokenAuxiliaryTextures:0,unboundTextureCount:0,texturedSurfaces:0,explicitColorSurfaces:0,vertexColorSurfaces:0,uncoloredSurfaces:1,undefinedColorSurfaces:0,brokenColorSurfaces:0,missingUvSurfaces:0,unresolvedReferences:0,issues:[]}
 const execute=()=>runBoundedReview({id:'random',visual:'prop',modelUrl:'no-network',fileName:'synthetic.glb',textureCount:1,policyContext:context}, {front:'fixture'}, {front:shot})
 if(failScore||missingFormula){await assert.rejects(execute,failScore?/score failed/:/吸引力|分类证据/);assert.equal(calls.filter(b=>b.stage==='score').length,1);return}
 const r=await execute();const spent=r.evaluation.observationBudget.used
 assert.equal(spent.opening,openings===1&&followup&&!outlineMove&&!failOpening&&!corruptOpening?2:openings)
 assert(spent.normal<=8);assert(spent.opening<=2);assert(calls.length<=12);assert.equal(spent.planning,1);assert.equal(spent.scoring,1)
 const observations=calls.filter(c=>c.stage==='efficient_observe');const firstHole=observations.findIndex(c=>c.target.geometryCandidateId)
 if(firstHole>=0)assert(observations.slice(firstHole).every(c=>c.target.geometryCandidateId),'openings after all normal parts')
 for(const id of new Set(observations.map(c=>c.target.id)))assert(observations.filter(c=>c.target.id===id).length<=2)
 assert.equal(r.evaluation.inspectionTargets.length,4+openings)
 assert.deepEqual(r.evaluation.inspectionTargets.map(t=>t.id),r.evaluation.localReview.targets.map(t=>t.id))
 const expectedBase=dimensionValues ? .8854 : baseValue
 const expected=Number((expectedBase-(bareResource?.4:0)-(globalBlur?.04:0)-(outlineState==='strong_suspicion'?.03:outlineState==='confirmed'?.3:0)).toFixed(12))
 assert.equal(r.evaluation.eligibilityDecision,bareResource?'REJECT':expected<.90?'REVIEW':'PASS','resource and appeal gates apply without extra requests')
 if(bareResource){assert.equal(r.evaluation.integrityGates.texture.status,'fail');assert.equal(r.evaluation.materialResources.uncoloredSurfaces,1)}
 assert.equal(r.evaluation.retentionProbability,.92)
 assert.equal(r.evaluation.appealScore,expected)
 assert.equal(r.evaluation.visualScore,expectedBase)
 assert.equal(r.evaluation.visualScore,r.evaluation.appealScoreBreakdown.weightedBase)
 assert.deepEqual(r.evaluation.dimensions.map(d=>d.weight),[20,24,20,18,18])
 if(globalBlur){assert.equal(r.evaluation.appealScoreBreakdown.deductions[0].code,'texture_blur_minor');assert.equal(r.evaluation.appealScoreBreakdown.deductions[0].points,.04)}
 assert.equal(Object.hasOwn(r.evaluation.appealScoreBreakdown,'aiEstimatedAppeal'),false)
 assert.equal(r.evaluation.policyDecision.rawScores.appealScore,r.evaluation.appealScore)
 assert.equal(r.evaluation.policyDecision.appealScoreSource,'evidence_formula')
 assert.equal(r.evaluation.appealScoreBreakdown.version,'2026-11-06-evidence-appeal-v6')
 if(outlineState){assert.equal(r.evaluation.outlineObservations[0].status,outlineState);assert.equal(r.evaluation.policyDecision.findings.filter(f=>f.outlineGroupId).length,outlineState==='confirmed'?1:0)}
 if(outlineMove)assert.equal(fixture.moves,0)
 return {calls:calls.length,spent,moves:fixture.moves,decision:r.evaluation.eligibilityDecision}
}
const scenarios=[]
for(const options of [{},{openings:1},{openings:0},{followup:false},{failOpening:true},{corruptOpening:true},{failNormal:true},{noView:true},{failScore:true},{bareResource:true},{baseValue:.8},{baseValue:1},{globalBlur:true},{missingFormula:true},{dimensionValues:{contour:.91,shape:.88,surface:.85,material:.88,multiview:.91}},{dimensionValues:{contour:.91,shape:.88,surface:.85,material:.88,multiview:.91},globalBlur:true}])scenarios.push({options,result:await run(options)})
for(const outlineState of ['uncertain','strong_suspicion','confirmed'])scenarios.push({options:{outlineState,outlineMove:true},result:await run({outlineState,outlineMove:true})})
const repeated=[]
for(let round=0;round<3;round++){const result=await run({openings:1});assert.equal(result.calls,12);assert.equal(result.spent.opening,2);repeated.push(result)}
assert.notEqual(repeated[0].spent,repeated[1].spent)
console.log('PASS same model id evaluated three consecutive times: budget resets on every run.')
await fs.writeFile(path.join(out,'repeat-results.json'),JSON.stringify(repeated,null,2))
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(scenarios,null,2))
console.log(JSON.stringify(scenarios,null,2));console.log('PASS real bounded client: 19 scenarios, no network/rendering or hidden retries')
