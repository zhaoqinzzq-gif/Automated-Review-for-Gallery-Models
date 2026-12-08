import test from 'node:test';import assert from 'node:assert/strict';
import {efficientObservationSchemaForRequest} from '../src/efficientObservationRequestSchema.ts';
import {efficientObservationSchema,parseEfficientObservation} from '../src/efficientReview.ts';
const frame=id=>({id,targetId:'inspection-1',screenshot:{status:'ready',detail:'pixels'}});
test('current pixel IDs constrain new findings, actions and outline evidence',()=>{
 const s=efficientObservationSchemaForRequest([frame('real-0'),frame('real-1')]);
 for(const field of [s.properties.coverage.items.properties.frameId,s.properties.findings.items.properties.frameId,s.properties.nextView.items.properties.sourceFrame,s.properties.outlineObservations.items.properties.evidence.items.properties.frameId])assert.deepEqual(field.enum,['real-0','real-1']);
});
test('historical coverage is permitted only for coverage, not new evidence',()=>{
 const s=efficientObservationSchemaForRequest([frame('current')],[{frameId:'historical'}]);
 assert.deepEqual(s.properties.coverage.items.properties.frameId.enum,['current','historical']);assert.deepEqual(s.properties.findings.items.properties.frameId.enum,['current']);
});
test('twelve request schemas cannot mutate each other or shared quality rules',()=>{
 const before=JSON.stringify(efficientObservationSchema);const schemas=Array.from({length:12},(_,i)=>efficientObservationSchemaForRequest([frame('view-'+i)]));
 for(let i=0;i<12;i++){assert.deepEqual(schemas[i].properties.coverage.items.properties.frameId.enum,['view-'+i]);assert.deepEqual(schemas[i].properties.findings.items.properties.impact,efficientObservationSchema.properties.findings.items.properties.impact)}assert.equal(JSON.stringify(efficientObservationSchema),before);
});
test('empty frame lists rejected, evidence validator still rejects invented frame IDs',()=>{
 assert.throws(()=>efficientObservationSchemaForRequest([]),/缺少/);
 const raw={analysis:'observed',nextView:[],outcome:'initial',coverage:[{slot:'other',part:'hull',partId:'hull',state:'visible',evidence:'observed',frameId:'invented'}]};
 assert.throws(()=>parseEfficientObservation(raw,[frame('current')],3,'inspection-1','other'),/未观察/);
});
