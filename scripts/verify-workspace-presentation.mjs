import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import path from 'node:path'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const {sortByAppealDescending,modelKey,matchesModelQuery,readableModelName,resolveWorkspaceSelection,issueAcceptance,acceptancePresentation,formatEvaluationTime}=await import('../src/workspacePresentation.ts')
const rows=Array.from({length:30},(_,i)=>({id:`LOCAL-${i}`,prompt:`z-tripo-abcd1234 model ${i}`,fileName:`file-${i}.glb`,modelUrl:`/models/${i}`}))
test('readable titles leave raw filenames unchanged and search still covers ID/file/title',()=>{
 const before=JSON.stringify(rows);assert.equal(readableModelName(rows[1].prompt),'model 1');assert(matchesModelQuery(rows[12],'local-12'));assert(matchesModelQuery(rows[12],'FILE-12'));assert(!matchesModelQuery(rows[12],'no match'));assert.equal(JSON.stringify(rows),before)
})
test('selection follows stable filename and requested page only when selected model absent',()=>{
 assert.equal(resolveWorkspaceSelection(rows,'file-27.glb',1,12).visiblePage,3)
 assert.equal(resolveWorkspaceSelection(rows,'',2,12).selected,rows[12])
 assert.equal(resolveWorkspaceSelection([], 'stale',9,12).selected,undefined)
 const renumbered=rows.map((r,i)=>({...r,id:'new-'+i}));assert.equal(modelKey(resolveWorkspaceSelection(renumbered,'file-5.glb',3,12).selected),'file-5.glb')
})
test('saved evaluation time never substitutes the model file modification date',()=>{
 assert.equal(formatEvaluationTime(undefined),'时间未记录');assert.equal(formatEvaluationTime('invalid'),'时间未记录');assert.notEqual(formatEvaluationTime('2026-10-21T07:04:16Z'),'时间未记录')
})
test('acceptance display uses existing finding IDs; ambiguous matches do not get invented labels',()=>{
 const issue={region:'hand',category:'texture_blur'},finding={findingId:'f1',region:'hand',category:'texture_blur',status:'confirmed'}
 const evaluation={policyDecision:{findings:[finding]}},classification={findings:[{findingId:'f1',acceptability:'acceptable'}]}
 assert.equal(acceptancePresentation(issueAcceptance(evaluation,classification,issue,'confirmed')).label,'原样可接受')
 evaluation.policyDecision.findings.push({...finding,findingId:'f2'});assert.equal(issueAcceptance(evaluation,classification,issue,'confirmed'),undefined)
 assert.equal(acceptancePresentation(undefined).label,'已确认问题')
 assert(acceptancePresentation({acceptability:'unacceptable'}).rank<acceptancePresentation({acceptability:'acceptable'}).rank)
})

test('review appeal ordering is descending without rounding/mutation; unknown scores last and equal scores stable',()=>{
 const samples=[{id:'001',score:.87},{id:'099',score:.95},{id:'003',score:.95},{id:'002',score:undefined},{id:'004',score:NaN},{id:'005',score:Infinity},{id:'006',score:.870001},{id:'007',score:-.1},{id:'008',score:1.1},{id:'009',score:'0.99'}]
 const original=samples.slice();const ordered=sortByAppealDescending(samples,r=>r.score)
 assert.deepEqual(ordered.map(r=>r.id),['099','003','006','001','002','004','005','007','008','009']);assert.deepEqual(samples,original)
 assert.deepEqual(sortByAppealDescending([],r=>r.score),[])
})
