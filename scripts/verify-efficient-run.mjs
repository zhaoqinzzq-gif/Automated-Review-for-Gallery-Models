import assert from 'node:assert/strict'
import {readFile,writeFile,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const directory=process.argv[2]
const summary=JSON.parse(await readFile(directory+'/summary.json','utf8'))
const runtime=JSON.parse(await readFile(directory+'/runtime-code-hashes.json','utf8'))
for(const[file,hash]of Object.entries(runtime.hashes))assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),hash,'Runtime code changed during run '+file)
const stored=await(await fetch('http://127.0.0.1:5174/api/evaluations')).json()
const files=await readdir(directory)
const checked=[]
for(const item of summary){
 const record=JSON.parse(await readFile(directory+'/'+item.prefix+'-result.json','utf8'))
 assert.equal(item.strategy,'efficient');assert.equal(item.saved,true);assert.equal(item.error,undefined)
 assert.deepEqual(stored.evaluations[item.fileName].evaluation,record.result.evaluation,'UI store differs from run')
 assert.ok(Math.abs(item.stages.reduce((sum,stage)=>sum+stage.seconds,0)-item.totalSeconds)<.001)
 const calls=files.filter(file=>new RegExp('^'+item.prefix+'-request-\\d+\\.json$').test(file)).sort((left,right)=>Number(left.match(/-(\d+)\.json$/)[1])-Number(right.match(/-(\d+)\.json$/)[1]))
 assert.equal(calls.length,item.requests)
 const ledger=new Map();let sentImages=0;let duplicateImages=0;let failed=0;let observed=0
 for(const file of calls){
  const body=JSON.parse(await readFile(directory+'/'+file,'utf8'))
  const response=JSON.parse(await readFile(directory+'/'+file.replace('-request-','-response-'),'utf8'))
  const payload=response.payload
  sentImages+=payload.telemetry?.sentImages??0;duplicateImages+=payload.telemetry?.skippedDuplicates??0
  if(response.status!==200){failed++;continue}
  if(body.stage==='efficient_observe'){
   observed++
   const images=body.frames.flatMap(frame=>['detail','baseColor','geometry','withoutNormal','normalOnly'].map(channel=>frame.screenshot[channel]).filter(Boolean))
   assert.equal(payload.telemetry.sentImages,new Set(images).size+(payload.reference?.status==='available'?1:0))
   assert.ok(body.frames.length<=2)
   for(const removal of payload.result.retractions)ledger.delete(body.target.id+'/'+removal.findingId)
   for(const finding of payload.result.findings)ledger.set(body.target.id+'/'+finding.findingId,finding)
  }
  if(body.stage==='score')for(const finding of ledger.values())assert.ok(body.findings.some(final=>final.targetId===finding.targetId&&final.findingId===finding.findingId&&final.summary===finding.summary),'Previously recorded issue dropped')
 }
 for(const[index,issue]of record.result.evaluation.issues.entries()){
  assert.ok(issue.screenshot?.camera);assert.ok(issue.screenshot?.detail)
  assert.deepEqual(await readFile(directory+'/'+item.prefix+'-issue-'+index+'.jpg'),Buffer.from(issue.screenshot.detail.split(',')[1],'base64'))
 }
 checked.push({prefix:item.prefix,seconds:item.totalSeconds,requests:item.requests,observed,failed,sentImages,duplicateImages,confirmed:record.result.evaluation.issues.length,stored:true})
}
await writeFile(directory+'/verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),codeUnchanged:true,storedResultsMatch:true,stagesSumToTotal:true,findingsPreserved:true,originalEvidenceVerified:true,cases:checked},null,2))
console.log('PASS',JSON.stringify(checked,null,2))
