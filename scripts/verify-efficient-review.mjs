import assert from 'node:assert/strict'
import { parseEfficientObservation, mergeFindings, selectEfficientFrames, efficientObservationSchema } from '../src/efficientReview.ts'
import { inspectEfficientRegions } from '../src/efficientReviewClient.ts'
const camera={position:[0,0,4],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:1,near:.001,far:100}
const screenshot={status:'ready',detail:'first detail',geometry:'gray',baseColor:'color',camera,note:''}
const frame={id:'inspection-1-joint-0',targetId:'inspection-1',screenshot}
const coverage=['eye_1','eye_2','nose','mouth','cheeks_jaw'].map(slot=>({slot,part:slot,state:'visible',evidence:'clear visible surface',frameId:frame.id}))
const finding={findingId:'paint-1',targetId:'inspection-1',frameId:frame.id,status:'confirmed',region:'visible face',summary:'color is displaced',evidence:'color edge differs from geometric boundary',category:'texture_misalignment',dimension:'material',impact:'moderate',comparison:'baseColor',bounds:[{x:.2,y:.2,width:.3,height:.3}]}
const move={sourceFrame:frame.id,yaw:12,pitch:5,zoom:1,focusX:.5,focusY:.5,reason:'expose an unreadable required part'}
const base={analysis:'region inspected',outcome:'initial',coverage,qualityChecks:coverage.map(part=>({part:part.part,appearance:'observed local edges',correspondence:'compared color with shape',limitation:''})),findings:[finding],retractions:[],nextView:[],supplement:'none',followup:{kind:'none',impact:'not_applicable',question:'',expectedReveal:''}}
assert.equal(parseEfficientObservation(base,[frame],3,'inspection-1','face').complete,true)
assert.throws(()=>parseEfficientObservation({...base,coverage:coverage.slice(1)},[frame],3,'inspection-1','face'),/遗漏/)
assert.throws(()=>parseEfficientObservation({...base,qualityChecks:base.qualityChecks.slice(1)},[frame],3,'inspection-1','face'),/尚未核查/)
assert.throws(()=>parseEfficientObservation({...base,coverage:coverage.map(part=>({...part,frameId:'invented'}))},[frame],3,'inspection-1','face'),/未观察/)
const partial={...base,coverage:coverage.map(part=>part.slot==='eye_2'?{...part,state:'occluded'}:part),nextView:[move],followup:{kind:'coverage_gap',impact:'moderate',question:'second eye unreadable',expectedReveal:'expose actual eye surface'}}
const accepted=parseEfficientObservation(partial,[frame],3,'inspection-1','face')
assert.ok(accepted.nextView)
assert.equal(accepted.findings.length,1)
assert.equal(accepted.complete,false)
assert.equal(efficientObservationSchema.properties.nextView.items.properties.zoom.minimum,1)
const closer=parseEfficientObservation({...partial,nextView:[{...move,zoom:.6}]},[frame],3,'inspection-1','face')
assert.equal(closer.nextView,undefined)
assert.equal(closer.findings.length,1)
assert.equal(closer.complete,false)
assert.match(closer.stopReason,/不执行拉近/)
const recentered=parseEfficientObservation({...partial,nextView:[{...move,yaw:0,pitch:0,focusX:.9,zoom:1}]},[frame],3,'inspection-1','face')
assert.equal(recentered.nextView,undefined)
const wider=parseEfficientObservation({...partial,nextView:[{...move,zoom:1.2}]},[frame],3,'inspection-1','face')
assert.equal(wider.nextView.zoom,1.2)
const minor=parseEfficientObservation({...base,nextView:[move],followup:{kind:'important_ambiguity',impact:'minor',question:'minor seam',expectedReveal:'more detail'}},[frame],3,'inspection-1','face')
assert.equal(minor.nextView,undefined)
assert.match(minor.stopReason,/准入/)
const merged=mergeFindings(accepted.findings,[],[])
assert.equal(merged.length,1)
assert.equal(mergeFindings(merged,[],[{findingId:'paint-1',reason:'new evidence resolves it'}]).length,0)
const later={...frame,id:'inspection-1-joint-1',screenshot:{...screenshot,detail:'second detail'}}
assert.equal(selectEfficientFrames([frame,later],coverage,merged).length,2)
assert.equal(selectEfficientFrames([frame,later,{...later,id:'third'}],coverage,merged).length,2)
let calls=0;let moves=0
const target={id:'inspection-1',kind:'face',region:'face',applicability:'visible',rationale:'critical',locations:[],screenshot}
const interrupted=await inspectEfficientRegions([target],{request:async()=>{calls++;if(calls===1)return{result:partial};throw new Error('simulated upstream failure')},move:async()=>{moves++;return later.screenshot},relight:async()=>screenshot})
assert.equal(calls,2)
assert.equal(moves,1)
assert.equal(interrupted.findings.length,1)
assert.equal(interrupted.traces[0].status,'error')
assert.equal(interrupted.local[0].visibilityReview.status,'partial')
let failedCalls=0;let failedMoves=0
const blocked=await inspectEfficientRegions([target],{request:async()=>{failedCalls++;return{result:partial}},move:async()=>{failedMoves++;throw new Error('path blocked')},relight:async()=>screenshot})
assert.equal(failedCalls,1)
assert.equal(failedMoves,2)
assert.equal(blocked.findings.length,1)
assert.equal(blocked.traces[0].status,'error')
assert.equal(blocked.local[0].visibilityReview.status,'partial')
for(const kind of ['face','other']) {
 let zoomRequests=0;let zoomMoves=0
 const body=kind==='face'?{...partial,nextView:[{...move,zoom:.8}]}:{...base,coverage:[{slot:'other',part:'functional part',state:'unreadable',evidence:'partially visible',frameId:frame.id}],qualityChecks:[{part:'functional part',appearance:'visible shape',correspondence:'edges compared',limitation:'part blocked'}],nextView:[{...move,zoom:.8}],followup:partial.followup}
 const stopped=await inspectEfficientRegions([{...target,kind}],{request:async()=>{zoomRequests++;return{result:body}},move:async()=>{zoomMoves++;throw new Error('Must not move closer')},relight:async()=>screenshot})
 assert.equal(zoomRequests,1)
 assert.equal(zoomMoves,0)
 assert.equal(stopped.findings.length,1)
 assert.equal(stopped.frames[0].screenshot.detail,screenshot.detail)
 assert.equal(stopped.frames[0].screenshot.evidenceFraming,'region')
 assert.deepEqual(stopped.frames[0].screenshot.regionCamera,camera)
 const laterFrame={...frame,id:'new-view',screenshot:{...screenshot,evidenceFraming:'region',regionCamera:camera}}
 const anchored=selectEfficientFrames([...stopped.frames,laterFrame],coverage,stopped.findings)
 assert.equal(anchored[0].id,stopped.frames[0].id)
}
console.log('PASS first-round completion, coverage, immediate findings, face/non-face zoom rejection without extra request, original region anchoring, error preservation and bounded local fallback')

