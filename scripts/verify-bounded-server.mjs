import {build} from 'vite'
import fs from 'node:fs/promises'
import path from 'node:path'
import {Readable} from 'node:stream'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'.verification','bounded-server')
await fs.mkdir(out,{recursive:true})
await build({root,configFile:false,publicDir:false,logLevel:'silent',build:{ssr:path.join(root,'autonomousReviewPlugin.ts'),outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'server.mjs'}}}})
const {autonomousReviewPlugin}=await import(pathToFileURL(path.join(out,'server.mjs')).href)
let handler;const plugin=autonomousReviewPlugin({COMETAPI_API_KEY:'synthetic-test-key',COMETAPI_BASE_URL:'https://invalid.test/v1'});plugin.configureServer({middlewares:{use(route,fn){assert.equal(route,'/api/inspect-asset');handler=fn}}})
const image='data:image/jpeg;base64,'+'A'.repeat(2200)
const plan={stage:'focused_plan',boundedReview:'2026-10-21-bounded-v1',images:[{view:'front',imageDataUrl:image}],visual:'prop',model:'test'}
let requestCount=0
let responseMode='invalid_json'
const outputs=[]
globalThis.fetch=async(url,init)=>{requestCount++;assert.equal(url,'https://invalid.test/v1/responses');const body=JSON.parse(init.body);assert.equal(body.max_output_tokens,3500);assert(body.input[0].content[0].text.includes('不据此人审'));if(responseMode==='throw')throw Error('simulated disconnect');if(responseMode==='http_error')return Response.json({error:{message:'provider fail'}},{status:503});if(responseMode==='invalid_json')return Response.json({status:'completed',output_text:'not json'});if(responseMode==='invalid_schema')return Response.json({status:'completed',output_text:JSON.stringify({summary:'x'})});return Response.json({status:'completed',output_text:JSON.stringify({summary:'valid observed global view',faceAssessment:{status:'absent',reason:'prop'},targets:[],globalFindings:[]})})}
for(const mode of ['invalid_json','invalid_schema','http_error','throw','valid']){
 responseMode=mode;requestCount=0
 const req=Readable.from([Buffer.from(JSON.stringify(plan))]);req.method='POST';req.headers={}
 const result=await new Promise((resolve,reject)=>{const res={statusCode:200,setHeader(){},end(text){resolve({status:this.statusCode,body:JSON.parse(text)})}};Promise.resolve(handler(req,res)).catch(reject)})
 assert.equal(requestCount,1,mode+' must never retry upstream')
 assert.equal(result.status,mode==='valid'?200:500)
 assert.equal(result.body.telemetry.attempts.length,1)
 outputs.push({mode,requestCount,status:result.status})
}
await fs.writeFile(path.join(out,'results.json'),JSON.stringify(outputs,null,2));console.log(outputs);console.log('PASS server enforced one upstream attempt for success, HTTP errors, disconnects, invalid JSON and schema.')
