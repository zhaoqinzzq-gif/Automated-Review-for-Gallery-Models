import assert from 'node:assert/strict'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const directory=process.argv[2]
const summary=JSON.parse(await readFile(directory+'/summary.json','utf8'))
const imports=JSON.parse(await readFile(directory+'/imports.json','utf8'))
const expected=process.argv.slice(3)
if(expected.length)assert.deepEqual(summary.map(item=>item.projectId),expected,'Missing or reordered cases')
assert.equal(new Set(summary.map(item=>item.projectId)).size,summary.length,'Duplicate results')
const runtime=JSON.parse(await readFile(directory+'/runtime-code-hashes.json','utf8'))
for(const[file,hash]of Object.entries(runtime.hashes))assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),hash,'Review code changed during run: '+file)
const stored=await(await fetch('http://127.0.0.1:5174/api/evaluations')).json()
const checked=[]
for(const item of summary){
 assert.equal(item.saved,true,item.projectId+' not saved')
 assert.equal(item.error,undefined,item.projectId+' runner failed')
 assert.equal(item.model,'gpt-6-astra')
 assert.equal(item.strategy,'focused')
 assert.ok(imports.some(record=>record.projectId===item.projectId&&record.ok&&record.inputImageStatus==='ready'))
 const record=JSON.parse(await readFile(directory+'/'+item.prefix+'-result.json','utf8'))
 assert.equal(record.result.evaluation.autonomousReview.strategy,'focused')
 assert.ok(stored.evaluations[item.fileName])
 assert.deepEqual(stored.evaluations[item.fileName].evaluation,record.result.evaluation,'Saved evaluation differs from measured result')
 const times=record.timings
 assert.ok(Math.abs(item.stages.reduce((total,stage)=>total+stage.seconds,0)-times.totalSeconds)<.001)
 let previous=0
 for(const segment of times.segments){assert.ok(Math.abs(segment.startMs-previous)<.001);assert.ok(segment.endMs>=segment.startMs);previous=segment.endMs}
 assert.ok(Math.abs(previous/1000-times.totalSeconds)<.001)
 const wallSeconds=(Date.parse(times.finishedAt)-Date.parse(times.startedAt))/1000
 assert.ok(Math.abs(wallSeconds-times.totalSeconds)<5,'Clock duration inconsistent')
 for(const request of times.requests){assert.ok(request.seconds>=0);if(request.startMs!==undefined){assert.ok(request.endMs<=previous+5);assert.ok(Math.abs((request.endMs-request.startMs)/1000-request.seconds)<.001)}}
 for(const[index,issue]of record.result.evaluation.issues.entries())if(issue.screenshot?.detail){assert.ok(issue.screenshot.camera,'Evidence camera missing');assert.ok((await stat(directory+'/'+item.prefix+'-issue-'+index+'.jpg')).size>0)}
 checked.push({projectId:item.projectId,totalSeconds:item.totalSeconds,phaseSecondsSum:item.stages.reduce((sum,stage)=>sum+stage.seconds,0),aiDecision:item.aiDecision,queueDecision:item.queueDecision,issues:item.issues.length,concerns:item.concerns.length,requests:item.requests,unobservedTargets:item.targets.filter(target=>target.visibility!=='sufficient').map(target=>({region:target.region,status:target.visibility})),slowRequests:times.requests.filter(request=>request.seconds>=120).map(request=>({stage:request.stage,target:request.target,seconds:request.seconds,status:request.status,error:request.error}))})
}
await writeFile(directory+'/verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),reviewCodeUnchanged:true,recordsMatchSavedDemo:true,stageTimesSumToTotal:true,cases:checked},null,2))
console.log('PASS',checked.length,'models: saved Demo results, evidence images/cameras, timing sums/continuity and unchanged review code')
console.log(JSON.stringify(checked,null,2))
