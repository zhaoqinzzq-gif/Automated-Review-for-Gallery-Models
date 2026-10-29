import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&(spec.startsWith('./')||spec.startsWith('../'))&&!path.extname(spec))return next(spec+'.ts',ctx);throw e}}})
const { classifyAsIs, asIsRulesVersion, asIsDecisionLabels } = await import('../src/asIsClassification.ts')
const {inspectMaterialFile}=await import('../materialResourceFiles.ts')
const { applyPostScreening, postScreeningReason } = await import('../src/postScreening.ts')
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const store=path.join(root,'data','ai-evaluations.json')
const outArg=process.argv.indexOf('--out')
const out=path.resolve(outArg>=0 ? process.argv[outArg+1] : path.join(root,'.verification','material-appeal-results-20261021'))
if(out===path.dirname(store)||out.startsWith(path.dirname(store)+path.sep))throw Error('Derived reports must not be written into the raw data folder')
const hash=value=>createHash('sha256').update(value).digest('hex')
const before=await fs.readFile(store)
const records=Object.values(JSON.parse(before.toString('utf8'))).sort((a,b)=>a.modelId.localeCompare(b.modelId))
const beforeCounts={PASS:0,REVIEW:0,REJECT:0}
const counts={PASS:0,REVIEW:0,REJECT:0}
let networkCalls=0
const originalFetch=globalThis.fetch
globalThis.fetch=()=>{networkCalls++;throw Error('Reclassification must never call an AI/network endpoint')}
const models=[]
try {
  for(const r of records){
    const rawHash=hash(JSON.stringify(r.evaluation))
    const assetRoot=process.env.GEN3D_TEST_ASSET_ROOT || path.join(root,'public','models')
    const resources=inspectMaterialFile(path.join(assetRoot,r.fileName),assetRoot)
    const current=classifyAsIs(r.evaluation,resources)
    assert(current,`${r.modelId}: missing structured evidence`)
    assert.equal(applyPostScreening(r.evaluation,undefined,r.evaluation.hasTexture,resources),current.decision,`${r.modelId}: selector mismatch`)
    assert(postScreeningReason(r.evaluation,current.decision,undefined,r.evaluation.hasTexture,resources).startsWith(asIsDecisionLabels[current.decision]))
    assert.deepEqual(classifyAsIs(r.evaluation,resources),current,'nondeterministic classification')
    assert.equal(hash(JSON.stringify(r.evaluation)),rawHash,'raw report mutated')
    if(current.decision==='REJECT') {
      assert(current.supportingFindingIds.length>0 || current.material.action==='reject')
      assert(current.supportingFindingIds.every(id=>r.evaluation.policyDecision.findings.some(f=>f.findingId===id&&f.status==='confirmed')))
    }
    if(current.decision==='PASS'){assert(current.observedRegionCount>0);assert(r.evaluation.appealScore>.88);assert.equal(current.material.action,'allow')}
    assert(['PASS','REVIEW','REJECT'].includes(current.decision))
    if(current.decision==='PASS')assert(!current.reasonCodes.includes('essential_evidence_incomplete'))
    beforeCounts[r.evaluation.eligibilityDecision]=(beforeCounts[r.evaluation.eligibilityDecision]||0)+1
    counts[current.decision]++
    models.push({id:r.modelId,fileName:r.fileName,evaluatedAt:r.evaluatedAt,...current})
  }
} finally {globalThis.fetch=originalFetch}
assert.equal(networkCalls,0)
const afterHash=hash(await fs.readFile(store))
assert.equal(afterHash,hash(before),'evaluation store changed during replay')
const summary={version:asIsRulesVersion,total:records.length,before:beforeCounts,after:counts,changed:models.filter(m=>m.decision!==m.originalDecision).length,rejectedWithIncompleteEvidence:models.filter(m=>m.decision==='REJECT'&&m.evidenceStatus==='incomplete').length,reviewWithIncompleteEvidence:models.filter(m=>m.decision==='REVIEW'&&m.evidenceStatus==='incomplete').length,sufficientEvidence:models.filter(m=>m.evidenceStatus==='sufficient').length,runComplete:models.filter(m=>m.runStatus==='complete').length,runPartial:models.filter(m=>m.runStatus==='partial').length,storeSha256:afterHash,rawStoreUnchanged:true,rawEvaluationsUnchanged:true,aiRequests:0,networkCalls,gardenUpdated:false}
await fs.mkdir(out,{recursive:true})
await fs.writeFile(path.join(out,'reclassification.json'),JSON.stringify({summary,models},null,2))
await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2))
const md=['# 本地 Demo 原样接受度重分类结果','','当前规则：`'+asIsRulesVersion+'`。直接应用于实际列表；未重新进行 AI 测评，未发布 Garden。','','| 分类 | 旧结果 | 当前结果 |','|---|---:|---:|',...Object.entries(counts).map(([d,n])=>`| ${asIsDecisionLabels[d]} | ${beforeCounts[d]??0} | ${n} |`),'',`共 ${records.length} 份现有报告，${summary.changed} 项变更。${summary.rejectedWithIncompleteEvidence} 个拒绝项仍有其他未完成检查，但已有独立可靠拒绝依据。`,`通过 ${counts.PASS}、人审 ${counts.REVIEW}：按已有可见质量判断，未见范围仅记日志，不因其单独降级；不代表新增观察或验证了隐藏部位。`,'','原始文件 SHA256：`'+afterHash+'`（与执行前一致）。','','## 被拒绝的模型','','| 模型 | 原始分类 | 当前依据 |','|---|---|---|',...models.filter(m=>m.decision==='REJECT').map(m=>`| ${m.id} | ${asIsDecisionLabels[m.originalDecision]} | ${m.reasons.join('；').replaceAll('|','/')} |`),'','## 全量分类','','| 模型 | 原始 | 当前 | 必要证据 |','|---|---|---|',...models.map(m=>`| ${m.id} | ${asIsDecisionLabels[m.originalDecision]} | ${asIsDecisionLabels[m.decision]} | ${m.evidenceStatus==='sufficient'?'充分':'未完成'} |`),'','限制：仅重新应用已有结构化证据，不新增图像判断。旧字段不能充分区分的设计差异/材质不连续、未确认开口等保留边界；不会为了目标比例补足通过或拒绝。'].join('\n')
await fs.writeFile(path.join(out,'当前分类结果.md'),md)
console.log(JSON.stringify(summary,null,2))
