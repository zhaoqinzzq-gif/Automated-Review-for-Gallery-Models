import {mkdir,writeFile,readFile} from 'node:fs/promises'
const directory=process.argv[2]
const ids=process.argv.slice(3)
if(!directory||!ids.length)throw new Error('Supply output directory and project IDs')
await mkdir(directory,{recursive:true})
const records=JSON.parse(await readFile(directory+'/imports.json','utf8').catch(()=>'[]'))
for(const projectId of ids){
 if(records.some(record=>record.projectId===projectId&&record.ok)){console.log('Keep completed import',projectId);continue}
 const startedAt=new Date().toISOString();const started=performance.now()
 try{
  const response=await fetch('http://127.0.0.1:5174/api/tripo/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId}),signal:AbortSignal.timeout(420000)})
  const result=await response.json()
  const record={projectId,startedAt,finishedAt:new Date().toISOString(),seconds:(performance.now()-started)/1000,status:response.status,...result}
  records.push(record);await writeFile(directory+'/imports.json',JSON.stringify(records,null,2))
  console.log(JSON.stringify(record))
 }catch(error){const record={projectId,startedAt,finishedAt:new Date().toISOString(),seconds:(performance.now()-started)/1000,ok:false,error:error.message};records.push(record);await writeFile(directory+'/imports.json',JSON.stringify(records,null,2));console.log(JSON.stringify(record))}
}
