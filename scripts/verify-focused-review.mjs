import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {parseFocusedPlan,parseFocusedObservation} from '../src/focusedReview.ts'
import {toGalleryEvaluation} from '../src/autonomousReview.ts'
const camera={position:[0,0,4],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:720/460,near:.001,far:100}
const screenshot={status:'ready',note:'original',evidenceScope:'global',viewName:'front',detail:'original pixels',camera,width:720,height:460}
const frames=[{id:'global-front',targetId:'whole-model',screenshot}]
const bounds={x:.1,y:.2,width:.4,height:.3}
const globalFinding={status:'confirmed',view:'front',region:'large visible damage',summary:'A large region is missing.',evidence:'Gap is visible in the original front view.',category:'surface_breakage',dimension:'surface',impact:'major',bounds:[bounds]}
const plan={summary:'Whole object independently inspected',faceAssessment:{status:'absent',reason:'Non-character object'},targets:[],globalFindings:[globalFinding]}
const parsed=parseFocusedPlan(plan,frames,'prop')
assert.equal(parsed.globalFindings[0].frameId,'global-front')
const trace={targetId:'whole-model',region:'whole',status:'completed',steps:[{analysis:plan.summary,frameId:'global-front'}]}
const evaluation=toGalleryEvaluation({summary:plan.summary,designIntent:'plain object',materialStyle:'simplified',dimensions:{contour:.9,shape:.9,surface:.6,material:.9,multiview:.9},findings:parsed.globalFindings},frames,[trace],[],true)
assert.equal(evaluation.issues[0].screenshot.detail,screenshot.detail)
assert.deepEqual(evaluation.issues[0].screenshot.camera,camera)
assert.equal(evaluation.issues[0].screenshot.defectBounds,undefined)
assert.equal(evaluation.issues[0].screenshot.evidenceScope,'global')
assert.equal(evaluation.eligibilityDecision,'REJECT')
assert.throws(()=>parseFocusedPlan({...plan,globalFindings:[{...globalFinding,view:'invented'}]},frames),/标准视角/)
assert.throws(()=>parseFocusedPlan({...plan,faceAssessment:{status:'present',reason:'A visible face'}},frames,'character'),/遗漏面部/)
const target={id:'initial',kind:'face',applicability:'visible',inspectionClass:'face',region:'face',rationale:'critical region',locations:[{view:'front',...bounds}]}
const minor={...target,id:'trim',kind:'other',inspectionClass:'minor_detail',region:'hidden decoration'}
const subject=parseFocusedPlan({...plan,targets:[target,minor],faceAssessment:{status:'present',reason:'face visible'}},frames,'character')
assert.equal(subject.targets.length,1)
assert.equal(subject.omitted[0].region,'hidden decoration')
assert.throws(()=>parseFocusedPlan({...plan,targets:[{...target,applicability:'not_applicable'}],faceAssessment:{status:'present',reason:'visible'}},frames),/无需核查/)
const localFrames=[{id:'local-0',targetId:'inspection-1',screenshot:{...screenshot,evidenceScope:'local',baseColor:'color',geometry:'gray'}}]
const finding={...globalFinding,targetId:'inspection-1',frameId:'local-0',comparison:'baseColor'}
assert.equal(parseFocusedObservation({analysis:'Observed independently',nextView:[],findings:[finding]},localFrames,0,'inspection-1').findings.length,1)
assert.throws(()=>parseFocusedObservation({analysis:'Still checking',nextView:[{sourceFrame:'local-0',focusX:.5,focusY:.5,yaw:10,pitch:0,zoom:.9,reason:'expose useful surface'}],findings:[finding]},localFrames,2,'inspection-1'),/补拍未完成/)
assert.throws(()=>parseFocusedObservation({analysis:'wrong frame',nextView:[],findings:[{...finding,frameId:'invented'}]},localFrames,0,'inspection-1'),/机位/)
const preserved=JSON.parse(fs.readFileSync('outputs/focused-review-baseline/camera-hashes.json','utf8'))
for(const[file,expected]of Object.entries(preserved))assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),expected,file+' changed camera policy')
console.log('PASS focused routing, face obligation, no speculative global camera, original whole-view pixels/projection preserved, observations directly produce grounded findings, original camera algorithms byte-identical')
