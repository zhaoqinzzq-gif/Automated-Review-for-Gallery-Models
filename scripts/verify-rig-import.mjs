import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'rolldown'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const output=path.join(root,'.verification/skin-review-20261028/import-fixture')
await fs.mkdir(output,{recursive:true})
const fixture={calls:[],imageCalls:[],current:'static-operator',status:'success',failExport:false,archive:false}
globalThis.__rigImport=fixture
const bundle=path.join(output,'plugin.mjs')
await build({input:path.join(root,'tripoSyncPlugin.ts'),platform:'node',plugins:[{name:'isolated-import-fixture',resolveId(source){
 if(source==='node:child_process')return '\0fixture-child-process'
 if(source==='./tripoInputImages.ts')return '\0fixture-input-images'
},load(id){
 if(id==='\0fixture-child-process')return `import fs from 'node:fs';export function execFile(binary,args,options,callback){const f=globalThis.__rigImport;f.calls.push([...args]);let value={};if(args[0]==='project'&&args[1]==='get')value={project_id:args[2],project_name:'same-model',operator:{operator_id:f.current,status:f.status}};else if(args[0]==='export'){if(f.failExport)return callback(new Error('fixture download failure'));const target=args[args.indexOf('--output')+1];fs.writeFileSync(target,f.archive?'PK\\u0003\\u0004archive':'glTFfixture-model');value={ok:true}}else return callback(new Error('Unexpected CLI call'));callback(null,JSON.stringify(value),'')};execFile[Symbol.for('nodejs.util.promisify.custom')]=(...args)=>new Promise((resolve,reject)=>execFile(...args,(error,stdout,stderr)=>error?reject(error):resolve({stdout,stderr})));`
 if(id==='\0fixture-input-images')return `export function selectPrimaryInputImage(record){return{inputImages:record?.inputImages??[],inputImageFiles:record?.inputImageFiles??[]}};export async function downloadInputImages(project,operator){globalThis.__rigImport.imageCalls.push({project,operator});return{inputImages:[],inputImageFiles:[],inputImageStatus:'unavailable'}};`
}}],output:{file:bundle,format:'esm',codeSplitting:false}})
const {tripoSyncPlugin,detectModelExtension}=await import(pathToFileURL(bundle).href)
const dataRoot=path.join(output,'isolated-library-'+Date.now());await fs.mkdir(path.join(dataRoot,'models'),{recursive:true})
const oldDataRoot=process.env.GEN3D_DATA_ROOT;process.env.GEN3D_DATA_ROOT=dataRoot
const routes=[];tripoSyncPlugin({TRIPO_ACCOUNT_CLI:process.execPath}).configureServer({middlewares:{use(route,handler){routes.push({route,handler})}}})
const handler=routes.find(x=>x.route==='/api/tripo/import').handler
async function request(body){let text;const response={statusCode:200,setHeader(){},end(value){text=value}};const req={method:'POST',async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({animationMode:'none',...body}))}};await handler(req,response);return {status:response.statusCode,...JSON.parse(text)}}
const list=async()=>JSON.parse(await fs.readFile(path.join(dataRoot,'models/.tripo-imports.json'),'utf8'))
const imports=[]
test('same project can import static, rig and animation variants, keeping earlier files/records; per-operator cache only',async()=>{
 let a=await request({projectId:'project-one'});assert(a.ok&&!a.alreadyImported,JSON.stringify(a));assert.equal(a.operatorId,'static-operator');imports.push(a)
 const first=await fs.readFile(path.join(dataRoot,'models',a.fileName));const callsBefore=fixture.calls.length
 a=await request({projectId:'project-one'});assert(a.alreadyImported);assert.equal(fixture.calls.length,callsBefore+1)
 fixture.current='rig-operator';a=await request({projectId:'project-one'});assert(a.ok&&!a.alreadyImported,JSON.stringify(a));assert.equal(a.operatorId,'rig-operator');imports.push(a)
 fixture.current='animation-operator';a=await request({projectId:'project-one'});assert(a.ok&&!a.alreadyImported,JSON.stringify(a));assert.equal(a.operatorId,'animation-operator');imports.push(a)
 assert.equal(new Set(imports.map(x=>x.fileName)).size,3);assert.equal((await list()).length,3)
 assert.deepEqual(await fs.readFile(path.join(dataRoot,'models',imports[0].fileName)),first)
 const exports=fixture.calls.filter(a=>a[0]==='export');assert.equal(exports.length,3);assert(exports.every(a=>a.includes('--operator-id')&&!a.includes('--format')&&!a.includes('--with-animation')))
 // Download existing operator bytes only; do not submit a conversion/rigging/animation job.
})
test('explicit historical rig does not get blocked by pending current operation and does not return cached static bytes',async()=>{
 fixture.current='pending-op';fixture.status='running'
 let r=await request({projectId:'project-one',operatorId:'rig-operator'});assert(r.ok&&r.alreadyImported);assert.equal(r.fileName,imports[1].fileName)
 r=await request({projectId:'project-one',operatorId:'other-ready-history'});assert(r.ok&&!r.alreadyImported);assert.equal(r.operatorId,'other-ready-history')
 const before=(await list()).length;r=await request({projectId:'project-one'});assert.equal(r.ok,false);assert.match(r.error,/not ready/);assert.equal((await list()).length,before)
 fixture.status='success'
})
test('malformed operator ID rejected before CLI; archive/failure cannot remove existing models',async()=>{
 const beforeCalls=fixture.calls.length;const invalid=await request({projectId:'project-one',operatorId:'../other'});assert.equal(invalid.status,400);assert.equal(fixture.calls.length,beforeCalls)
 const records=await list();fixture.failExport=true;let r=await request({projectId:'project-one',operatorId:'failure'});assert.equal(r.ok,false);fixture.failExport=false
 fixture.archive=true;r=await request({projectId:'project-one',operatorId:'zip-result'});assert.equal(r.ok,false);assert.match(r.error,/压缩包|ZIP/);fixture.archive=false
 assert.deepEqual(await list(),records);const files=await fs.readdir(path.join(dataRoot,'models'));assert(!files.some(f=>f.startsWith('.tripo-download-')))
 for(const r of records)assert((await fs.stat(path.join(dataRoot,'models',r.fileName))).size>0)
})
test('content type sniffing supports binary and ASCII FBX but never treats ZIP as GLB',async()=>{
 const f=path.join(output,'format-probe.bin');await fs.writeFile(f,'; FBX 7.4.0 project file\nFBXHeaderExtension: {');assert.equal(detectModelExtension(f),'.fbx')
 await fs.writeFile(f,'Kaydara FBX Binary  \0\x1a\0');assert.equal(detectModelExtension(f),'.fbx')
 await fs.writeFile(f,'PK\x03\x04');assert.throws(()=>detectModelExtension(f),/压缩包/)
})
process.on('exit',()=>{if(oldDataRoot===undefined)delete process.env.GEN3D_DATA_ROOT;else process.env.GEN3D_DATA_ROOT=oldDataRoot})
