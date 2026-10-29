import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import crypto from 'node:crypto'
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(s.startsWith('./')||s.startsWith('../'))&&!path.extname(s))return n(s+'.ts',c);throw e}}})
const {TextureLoader,Texture}=await import('three')
const {loadModelAsset}=await import('../src/modelAssetLoader.ts')
const {disposeObjectResources}=await import('../src/modelEvidenceRenderer.ts')
const dir=path.resolve('.verification/skin-review-20261028')
const files=JSON.parse(fs.readFileSync(path.join(dir,'existing-fbx-audit.json'),'utf8')).filter(x=>x.status==='ready').map(x=>x.fileName)
assert(files.length>0)
globalThis.window={location:{href:'https://offline-source.invalid/'},URL:globalThis.URL};globalThis.self=globalThis
const realFetch=globalThis.fetch,realTextureLoad=TextureLoader.prototype.load
TextureLoader.prototype.load=function(url,onLoad){const t=new Texture();onLoad?.(t);this.manager.itemStart(url);this.manager.itemEnd(url);return t}
const records=[]
try{for(const file of files){const data=fs.readFileSync(path.join('public/models',file)),before=crypto.createHash('sha256').update(data).digest('hex');globalThis.fetch=async url=>{assert.equal(url,'https://offline-source.invalid/model');return new Response(data)};const model=await loadModelAsset('https://offline-source.invalid/model');try{const rig=model.userData.rig,audit=model.userData.skinWeightAudit;assert(rig.skinnedMeshCount>0&&rig.boneCount>0);assert.equal(audit.status,'ready');records.push({file,rig,audit:{status:audit.status,vertexCount:audit.vertexCount,numericalValidity:audit.numericalValidity,invalidVertices:audit.invalidVertices},sourceSha256:before});assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join('public/models',file))).digest('hex'),before)}finally{disposeObjectResources(model)}}}finally{globalThis.fetch=realFetch;TextureLoader.prototype.load=realTextureLoad}
fs.writeFileSync(path.join(dir,'existing-rig-loader-verification.json'),JSON.stringify({records,realNetworkRequests:0,aiRequests:0,texturePixelsDecoded:false,gpuTest:false},null,2));console.log(records.map(r=>({file:r.file,bones:r.rig.boneCount,skins:r.rig.skinnedMeshCount,animations:r.rig.animationCount,validity:r.audit.numericalValidity})))
