import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {writeDetailedTimingReport,detailedTimingOverview} from './render-detailed-timings.mjs'
import {writeRequestReplay} from './render-request-image-replay.mjs'
const directory=process.argv[2]
if(!directory)throw new Error('Supply evaluation directory')
const summary=JSON.parse(await readFile(directory+'/summary.json','utf8'))
await writeRequestReplay(directory)
const detailedTimings=await writeDetailedTimingReport(directory)
const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const duration=value=>{if(typeof value!=='number')return '—';if(value<60)return value.toFixed(1)+'秒';const rounded=Math.round(value);return Math.floor(rounded/60)+'分'+String(rounded%60).padStart(2,'0')+'秒'}
const labels={PASS:'通过',REVIEW:'人工审核',REJECT:'拒绝',INVALID:'无效'}
const modes={sufficient:'目标可观察',partial:'部分遮挡/未看全',unobservable:'无法有效观察',error:'取景未完成'}
const stages=summary.find(item=>item.stages)?.stages??[]
let table='<table><thead><tr><th>阶段</th>'+summary.map(item=>'<th>'+escape(item.prefix)+'</th>').join('')+'</tr></thead><tbody>'
for(const stage of stages)table+='<tr><th>'+(['camera_acquisition','local_observation'].includes(stage.phase)?'<a href="#summary-'+stage.phase+'">'+escape(stage.label)+' · 查看细分</a>':escape(stage.label))+'</th>'+summary.map(item=>'<td>'+duration(item.stages?.find(entry=>entry.phase===stage.phase)?.seconds)+'</td>').join('')+'</tr>'
table+='<tr class="total"><th>测评总耗时</th>'+summary.map(item=>'<td>'+duration(item.totalSeconds)+'</td>').join('')+'</tr>'
table+='<tr><th>导入模型＋主输入图（另计）</th>'+summary.map(item=>'<td>'+duration(item.importSeconds)+'</td>').join('')+'</tr>'
table+='<tr><th>导入＋测评合计</th>'+summary.map(item=>'<td>'+duration(item.importAndReviewSeconds)+'</td>').join('')+'</tr></tbody></table>'
const markdown=['# 模型测评结果与阶段耗时','', '测评日期：2026-10-14（Asia/Shanghai）。评审模型：GPT-6 ASTRA；流程：重点区域试验。各模型按顺序运行，未修改判断规则。','', '测评总耗时从模块及模型资源准备开始，到保存结果成功结束；下载模型和主输入图另计，不包含浏览器启动和模型之间的等待。阶段为端到端墙钟时间，包含本地计算、网络等待和该阶段内部重试，不等于纯模型推理时间。','', '| 阶段 | '+summary.map(item=>item.prefix).join(' | ')+' |','| --- | '+summary.map(()=> '---:').join(' | ')+' |']
for(const stage of stages)markdown.push('| '+stage.label+' | '+summary.map(item=>duration(item.stages?.find(entry=>entry.phase===stage.phase)?.seconds)).join(' | ')+' |')
markdown.push('| **测评总耗时** | '+summary.map(item=>'**'+duration(item.totalSeconds)+'**').join(' | ')+' |')
markdown.push('| 导入（另计） | '+summary.map(item=>duration(item.importSeconds)).join(' | ')+' |','')
let sections=''
for(const item of summary){
 const raw=JSON.parse(await readFile(directory+'/'+item.prefix+'-result.json','utf8'))
 const evaluation=raw.result?.evaluation
 const source=raw.row?.inputImageUrls?.[0]
 const title=raw.row?.prompt?.replace(/^z tripo [0-9a-f]+ /,'')??item.prefix
 const errors=raw.timings.requests.filter(request=>request.error||request.status>=400)
 const missing=item.targets?.filter(target=>target.visibility!=='sufficient')??[]
 const visualWarnings=errors.length||missing.length
 markdown.push('## '+item.prefix+' · '+title,'','完整ID：'+item.projectId,'','最终栏目：'+(labels[item.queueDecision]??'未完成')+'；AI原始判定：'+(labels[item.aiDecision]??'未完成')+'；保留概率：'+(item.score?.toFixed(2)??'—')+'；请求数：'+item.requests+'。','')
 if(evaluation?.issueSummary)markdown.push(evaluation.issueSummary,'')
 sections+='<section id="'+item.prefix+'"><div class="model-head"><div><h2>'+escape(title)+'</h2><p class="id">'+escape(item.projectId)+'</p><p><span class="badge '+escape(item.queueDecision)+'">'+escape(labels[item.queueDecision]??'未完成')+'</span>　保留概率 '+(item.score?.toFixed(2)??'—')+'　·　'+duration(item.totalSeconds)+'　·　'+item.requests+' 次请求</p></div>'+(source?'<a href="'+escape(source)+'" target="_blank"><img class="reference" src="'+escape(source)+'" alt="主输入图"></a>':'')+'</div>'
 if(item.error)sections+='<p class="warning">流程错误：'+escape(item.error)+'</p>'
 if(evaluation){
  sections+='<p>'+escape(evaluation.issueSummary)+'</p><p class="meta">AI原始判定：'+escape(labels[item.aiDecision])+'；最终栏目经过Demo原有二次筛选。以下为本轮AI判断，不代表已由人工逐项确认。</p>'
  sections+='<div class="gallery">'
  for(const[issueIndex,issue]of evaluation.issues.entries()){
   const file=item.prefix+'-issue-'+issueIndex+'.jpg'
   const explanation=issue.screenshot?.note??issue.rationale
   markdown.push('- '+explanation+'（'+issue.region+'）')
   sections+='<article class="issue"><h3>'+escape(issue.region)+'</h3><p>'+escape(explanation)+'</p>'+(issue.screenshot?.detail?'<a href="'+file+'" target="_blank"><img src="'+file+'" alt="'+escape(issue.region)+'证据图"></a>':'<p>没有有效截图</p>')+'<details><summary>判断依据</summary><p>'+escape(issue.rationale)+'</p></details></article>'
  }
  if(!evaluation.issues.length)sections+='<p>本轮没有已确认问题。</p>'
  sections+='</div>'
  if(evaluation.autonomousReview?.concerns.length){sections+='<h3>待人工确认</h3><ul>';markdown.push('','待人工确认：');for(const concern of evaluation.autonomousReview.concerns){sections+='<li>'+escape(concern.summary)+'</li>';markdown.push('- '+concern.summary)}sections+='</ul>'}
  if(visualWarnings){sections+='<div class="warning"><b>观察范围与流程限制</b><ul>';markdown.push('','观察限制：');for(const target of missing){sections+='<li>'+escape(target.region)+'：'+escape(modes[target.visibility]??target.visibility)+'；'+escape(target.stopReason)+'</li>';markdown.push('- '+target.region+'：'+(modes[target.visibility]??target.visibility)+'；'+target.stopReason)}for(const error of errors){markdown.push('- 请求失败 '+error.stage+'：'+(error.error??error.status));sections+='<li>'+escape(error.stage)+'：'+escape(error.error??error.status)+'</li>'}sections+='</ul></div>'}
  sections+='<details><summary>重点区域取景（'+(item.targets?.length??0)+'处）</summary><div class="gallery">'+(item.targets??[]).map((target,index)=>!evaluation.localReview?.targets[index]?.screenshot?.detail?'<figure><p>'+escape(target.region)+'</p><p class="meta">未取得有效近景；该区域不作正常判定。</p></figure>':'<figure><a href="'+item.prefix+'-target-'+index+'.jpg" target="_blank"><img src="'+item.prefix+'-target-'+index+'.jpg" alt="'+escape(target.region)+'"></a><figcaption>'+escape(target.region)+' · '+escape(modes[target.visibility]??target.visibility)+'</figcaption></figure>').join('')+'</div></details>'
 }
 sections+='<details><summary>每次AI请求耗时</summary><table><thead><tr><th>阶段</th><th>区域</th><th>秒</th><th>状态</th></tr></thead><tbody>'+raw.timings.requests.map(request=>'<tr><td>'+escape(request.stage)+'</td><td>'+escape(request.target??'—')+'</td><td>'+request.seconds.toFixed(3)+'</td><td>'+escape(request.error??request.status)+'</td></tr>').join('')+'</tbody></table></details></section>'
 markdown.push('')
}
const html='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>模型测评结果与耗时 · 2026-10-14</title><style>body{margin:0;background:#edf1f4;color:#1a2934;font:16px/1.7 system-ui}main{max-width:1280px;margin:auto;padding:24px}header,section{padding:24px;background:white;border:1px solid #d5dfe6;border-radius:12px;margin-bottom:22px}h1{font-size:27px;margin:0}h2{font-size:23px;margin:0}h3{font-size:17px;margin:0 0 8px}.model-head{display:flex;justify-content:space-between;gap:24px}.reference{max-width:160px;max-height:190px;border-radius:7px}.id,.meta{color:#637988;font-size:14px}.id{overflow-wrap:anywhere}.badge{border-radius:16px;padding:5px 13px;background:#e6edf2}.REJECT{background:#ffe4e0;color:#9e2e28}.REVIEW{background:#fff1cc;color:#7a5714}.PASS{background:#e2f2e8;color:#236c42}table{width:100%;border-collapse:collapse;font-size:14px}th,td{border-bottom:1px solid #dce4e9;text-align:left;padding:11px}thead,.total{background:#edf4f8}.total{font-weight:700}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}.issue,figure{margin:0;padding:14px;border:1px solid #e0e6eb;border-radius:8px}.gallery img{display:block;width:100%;height:270px;object-fit:contain;background:#252c32;border-radius:5px}.issue p{font-size:14px}.warning{padding:14px;background:#fff5df;border:1px solid #edd7a8;border-radius:8px;margin:16px 0;font-size:14px}details{margin:18px 0}summary{cursor:pointer;font-weight:600}nav a{margin-right:16px}a{color:#286c94}.table-scroll{overflow:auto}.note{font-size:14px;color:#586b79}@media(max-width:650px){main{padding:10px}header,section{padding:16px}.model-head{flex-direction:column}.reference{max-height:140px}.gallery{grid-template-columns:1fr}}</style><main><header><h1>模型测评结果与阶段耗时</h1><p>2026-10-14 · GPT-6 ASTRA · 重点区域试验 · 顺序执行</p><nav>'+summary.map(item=>'<a href="#'+item.prefix+'">'+item.prefix+'</a>').join('')+'<a href="request-images/index.html">查看每次请求给AI的原图</a><a href="/" target="_blank">打开 Demo（可点击证据图查看3D）</a></nav><p class="note">总耗时从模型资源准备开始，到评测记录保存结束；导入单独计时，不包含浏览器启动和模型之间等待。相邻阶段互不重叠，总和等于总耗时；表中小数已四舍五入。</p><p class="note">取景阶段包含初始局部截图、几何机位计算、可见性反馈及首个区域照明准备；质量观察阶段包含后续区域照明、AI分析和必要补拍。每次AI请求耗时可展开查看，包含网络与服务端内部重试，不能拆成纯推理时间。</p><div class="table-scroll">'+table+'</div><p><a href="stage-timings.csv" download>下载阶段耗时 CSV</a> · <a href="report.md" download>下载文字结果</a> · <a href="summary.json" download>下载结果摘要 JSON</a></p></header>'+detailedTimingOverview(detailedTimings)+sections+'</main></html>'
const csvRows=[['project_id','model','strategy','phase','phase_label','seconds','import_seconds','total_seconds','ai_requests','ai_decision','queue_decision']]
for(const item of summary)for(const stage of item.stages??[])csvRows.push([item.projectId,item.model,item.strategy,stage.phase,stage.label,stage.seconds.toFixed(6),item.importSeconds.toFixed(6),item.totalSeconds.toFixed(6),item.requests,item.aiDecision,item.queueDecision])
const csv='\uFEFF'+csvRows.map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
await writeFile(directory+'/stage-timings.csv',csv)
await writeFile(directory+'/report.md',markdown.join('\n'))
await writeFile(directory+'/report.html',html)
console.log(path.resolve(directory+'/report.html'))
