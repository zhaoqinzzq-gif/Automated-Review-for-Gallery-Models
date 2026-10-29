import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { saveStoredEvaluation, getStoredEvaluation, evaluationStorePlugin } from '../evaluationStorePlugin.ts'
test('explicit rerun archives previous result, queued saves retain both models, errors are separate and redacted',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'gen3d-history-test-'));const previous=process.env.GEN3D_DATA_ROOT;process.env.GEN3D_DATA_ROOT=root
 try {
  const old={modelId:'A',fileName:'same.glb',evaluation:{eligibilityDecision:'REVIEW',score:.69},evaluatedAt:'before'};await saveStoredEvaluation(old)
  const next={...old,evaluation:{eligibilityDecision:'PASS',score:.92},evaluatedAt:'after'}
  await Promise.all([saveStoredEvaluation(next),saveStoredEvaluation({modelId:'B',fileName:'other.glb',evaluation:{score:.8}})])
  assert.equal(getStoredEvaluation('same.glb').evaluatedAt,'after')
  const archive=path.join(root,'data/evaluation-history',crypto.createHash('sha256').update('same.glb').digest('hex'))
  const names=await fs.readdir(archive);assert.equal(names.length,1);assert.deepEqual(JSON.parse(await fs.readFile(path.join(archive,names[0]),'utf8')),old)
  const store=JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8'));assert.equal(Object.keys(store).length,2)
  const routes=new Map();evaluationStorePlugin().configureServer({middlewares:{use(k,v){routes.set(k,v)}}})
  let result;const res={statusCode:0,setHeader(){},end(text){result=JSON.parse(text)}}
  await routes.get('/api/evaluation-failures')({method:'POST',async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({modelId:'A',stage:'screenshot',message:'Bearer mocksecret https://secret.invalid/x sk-exampletoken gdn_mock'}))}},res)
  assert.equal(result.ok,true);const failures=await fs.readdir(path.join(root,'data/evaluation-failures'));const saved=await fs.readFile(path.join(root,'data/evaluation-failures',failures[0]),'utf8');assert(!saved.includes('mocksecret'));assert(!saved.includes('secret.invalid'));assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'data/ai-evaluations.json'),'utf8')),store)
 }finally{if(previous===undefined)delete process.env.GEN3D_DATA_ROOT;else process.env.GEN3D_DATA_ROOT=previous}
})
