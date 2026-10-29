import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {applyAutonomousScores,readAutonomousScores} from '../src/autonomousScoring.ts'
const directory='outputs/autonomous-final-scores-'+new Date().toISOString().replace(/[:.]/g,'-')
await mkdir(directory,{recursive:true});console.log('OUTPUT',directory)
const samples=[
 {prefix:'fe1e88e8',source:'outputs/autonomous-trial-2026-10-13T08-12-31-629Z/fe1e88e8-request-1.json'},
 {prefix:'fc9e7fa3',source:'outputs/autonomous-trial-2026-10-13T08-12-31-629Z/fc9e7fa3-request-1.json'},
 {prefix:'82ee13fc',source:'outputs/autonomous-trial-2026-10-13T09-19-06-257Z/82ee13fc-request-1.json',result:'outputs/autonomous-trial-2026-10-13T09-19-06-257Z/82ee13fc.json'},
]
const stored=await(await fetch('http://127.0.0.1:5174/api/evaluations')).json()
for(const sample of samples){
 const previous=Object.values(stored.evaluations).find(record=>record.fileName.includes(sample.prefix))
 await writeFile(directory+'/'+sample.prefix+'-previous.json',JSON.stringify(previous))
 const record=structuredClone(previous)
 if(sample.result){const result=JSON.parse(await readFile(sample.result,'utf8'));record.evaluation=result.evaluation;record.judgeModel=result.model;record.evaluation.hasTexture=previous.evaluation.hasTexture;record.evaluation.materialEvidence.textureContribution=previous.evaluation.hasTexture?record.evaluation.materialEvidence.semanticSeparation:0}
 const evaluation=record.evaluation
 const source=JSON.parse(await readFile(sample.source,'utf8'))
 const findings=[...evaluation.issues.map(issue=>({status:'confirmed',region:issue.region,summary:issue.screenshot?.note,evidence:issue.rationale,category:issue.category,impact:issue.severity>=.75?'major':issue.severity>=.45?'moderate':'minor'})),...evaluation.autonomousReview.concerns.map(item=>({status:'uncertain',region:item.region,summary:item.summary}))]
 const body={stage:'score',model:'gpt-6-astra',fileName:record.fileName,images:source.images,findings,traces:evaluation.autonomousReview.observations}
 const response=await fetch('http://127.0.0.1:5174/api/inspect-asset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(660000)})
 const payload=await response.json();await writeFile(directory+'/'+sample.prefix+'-response.json',JSON.stringify(payload))
 if(!response.ok||!payload.ok)throw new Error(payload.error)
 const updated={...evaluation,dimensions:evaluation.dimensions.map(dimension=>({...dimension,value:payload.result.dimensions[dimension.key]})),issueSummary:payload.result.summary}
 updated.visualScore=updated.dimensions.reduce((score,dimension)=>score+dimension.value*dimension.weight/100,0)
 record.evaluation=applyAutonomousScores(updated,readAutonomousScores(payload.result))
 record.evaluatedAt=new Date().toISOString()
 const saved=await fetch('http://127.0.0.1:5174/api/evaluations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(record)})
 await writeFile(directory+'/'+sample.prefix+'-record.json',JSON.stringify(record))
 console.log(sample.prefix,'saved',saved.status,'p',record.evaluation.retentionProbability,'visual',record.evaluation.visualScore,'confidence',record.evaluation.decisionConfidence,'findings unchanged',JSON.stringify(evaluation.issues)===JSON.stringify(record.evaluation.issues))
}
