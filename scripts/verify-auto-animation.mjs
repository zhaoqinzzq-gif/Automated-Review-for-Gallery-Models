import test from 'node:test'
import assert from 'node:assert/strict'
import {automaticAnimationImport} from '../src/automaticAnimationImport.ts'
const catalog=entries=>({ok:true,operatorId:'op',fingerprint:'fp',entries})
test('zero, single and multiple unknown-name entries automatically use all, no selected IDs',()=>{for(const entries of [[],[{id:'a',name:'unknown',downloadable:true}],[{id:'a',name:'same',downloadable:true},{id:'b',name:'same',downloadable:true}]])assert.deepEqual(automaticAnimationImport(catalog(entries)),{animationMode:'all',animationFingerprint:'fp',operatorId:'op'})})
test('failure, malformed response and unavailable entry never become model-only import',()=>{for(const payload of [null,{ok:false,error:'query failure'},catalog(undefined),catalog([{id:'a',downloadable:false}]),catalog([null])])assert.throws(()=>automaticAnimationImport(payload))})
