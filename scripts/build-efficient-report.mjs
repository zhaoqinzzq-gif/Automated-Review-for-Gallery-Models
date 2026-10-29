import { readFile, writeFile } from 'node:fs/promises'
import { writeRequestReplay } from './render-request-image-replay.mjs'
const directory=process.argv[2]
if(!directory)throw new Error('Supply run directory')
const baseline=JSON.parse(await readFile('outputs/requested-evaluation-2026-10-14/summary.json','utf8'))
const current=JSON.parse(await readFile(directory+'/summary.json','utf8'))
const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const duration=value=>typeof value==='number'?Math.floor(Math.round(value)/60)+'分'+String(Math.round(value)%60).padStart(2,'0')+'秒':'—'
const labels={PASS:'通过',REVIEW:'人工审核',REJECT:'拒绝',INVALID:'无效'}
const phaseLabels={asset_prepare:'模型资源准备',global_render:'全局截图',global_review:'全局观察与分流',camera_acquisition:'机位准备与可见性核查',local_observation:'重点质量核查与必要补拍',scoring:'汇总评分',evidence_capture:'整理证据图',persist_result:'保存到 Demo'}
let notes={}
try{notes=JSON.parse(await readFile(directory+'/comparison-notes.json','utf8'))}catch{}
const totalOld=current.reduce((sum,item)=>sum+(baseline.find(old=>old.prefix===item.prefix)?.totalSeconds??0),0)
const totalNew=current.reduce((sum,item)=>sum+(item.totalSeconds??0),0)
const oldCalls=current.reduce((sum,item)=>sum+(baseline.find(old=>old.prefix===item.prefix)?.requests??0),0)
const newCalls=current.reduce((sum,item)=>sum+(item.requests??0),0)
let sections='',timeline=''
const markdown=['# 精简评审实测对照','','同一 Demo 生产入口、ASTRA、逐模型串行执行。对照使用10月14日已保存的旧版实测，服务端负载和AI采样仍会造成波动，不是严格随机实验。','']
let table='<table><thead><tr><th>模型</th><th>旧版耗时</th><th>本轮耗时</th><th>请求数</th><th>原判定 → 本轮</th><th>结果核对</th></tr></thead><tbody>'
const timingRows=[['模型','阶段','秒']]
for(const item of current){
 const old=baseline.find(record=>record.prefix===item.prefix)
 const record=JSON.parse(await readFile(directory+'/'+item.prefix+'-result.json','utf8'))
 const evaluation=record.result?.evaluation
 const note=notes[item.prefix]??'待人工对照证据；相同判定不等于检出完全一致。'
 table+='<tr><td><a href="#'+item.prefix+'">'+item.prefix+'</a></td><td>'+duration(old?.totalSeconds)+'</td><td>'+duration(item.totalSeconds)+'</td><td>'+old?.requests+' → '+item.requests+'</td><td>'+escape(labels[old?.queueDecision])+' → '+escape(labels[item.queueDecision])+'</td><td>'+escape(note)+'</td></tr>'
 markdown.push('## '+item.prefix,'','旧版 '+duration(old?.totalSeconds)+' / '+old?.requests+'次；本轮 '+duration(item.totalSeconds)+' / '+item.requests+'次。','',note,'')
 sections+='<section id="'+item.prefix+'"><h2>'+item.prefix+' · '+escape(item.name)+'</h2><p>'+escape(item.projectId)+'</p><p><b>'+escape(labels[item.queueDecision]??'未完成')+'</b> · '+duration(item.totalSeconds)+' · '+item.requests+'次请求 · '+(item.saved?'已保存到Demo':'尚未保存')+'</p><p class="note">'+escape(note)+'</p><p>'+escape(evaluation?.issueSummary??item.error)+'</p><nav><a href="request-images/'+item.prefix+'.html">逐次请求原图和AI回答</a><a href="http://127.0.0.1:5174/">查看 Demo</a></nav><table><tr><th>阶段</th><th>旧版</th><th>本轮</th></tr>'
 for(const stage of item.stages??[]){sections+='<tr><td>'+escape(phaseLabels[stage.phase]??stage.label)+'</td><td>'+duration(old?.stages?.find(entry=>entry.phase===stage.phase)?.seconds)+'</td><td>'+stage.seconds.toFixed(3)+'秒</td></tr>';timingRows.push([item.prefix,phaseLabels[stage.phase]??stage.label,stage.seconds.toFixed(6)]);markdown.push('- '+(phaseLabels[stage.phase]??stage.label)+'：'+stage.seconds.toFixed(3)+'秒')}
 sections+='</table><div class="images">'
 for(const[index,issue]of(evaluation?.issues??[]).entries()){sections+='<article><h3>'+escape(issue.region)+'</h3><p>'+escape(issue.screenshot?.note??issue.rationale)+'</p><a href="'+item.prefix+'-issue-'+index+'.jpg"><img src="'+item.prefix+'-issue-'+index+'.jpg" alt="'+escape(issue.region)+'"></a></article>';markdown.push('- 确认问题：'+(issue.screenshot?.note??issue.rationale))}
 sections+='</div><details><summary>待确认及覆盖限制</summary><ul>'+(evaluation?.autonomousReview?.concerns??[]).map(concern=>'<li>'+escape(concern.summary)+'</li>').join('')+(item.targets??[]).filter(target=>target.visibility!=='sufficient').map(target=>'<li>'+escape(target.region+'：'+target.visibility+'；'+target.stopReason)+'</li>').join('')+'</ul></details></section>'
 timeline+='<section><h2>'+item.prefix+' 请求明细</h2><table><tr><th>请求</th><th>阶段</th><th>部位</th><th>端到端秒</th><th>上游尝试</th><th>发送图数</th><th>状态</th></tr>'
 for(const[index,request]of(record.timings.requests??[]).entries()){
  let response={};try{response=JSON.parse(await readFile(directory+'/'+item.prefix+'-response-'+(index+1)+'.json','utf8')).payload??{}}catch{}
  const attempts=response.telemetry?.attempts??[]
  timeline+='<tr><td><a href="request-images/'+item.prefix+'.html#request-'+(index+1)+'">#'+(index+1)+' 看图</a></td><td>'+escape(request.stage)+'</td><td>'+escape(request.target??'整体')+'</td><td>'+request.seconds.toFixed(3)+'</td><td>'+attempts.map((attempt,attemptIndex)=>'#'+(attemptIndex+1)+' '+attempt.seconds.toFixed(2)+'秒 '+(attempt.error?'失败':'成功')).join('<br>')+'</td><td>'+escape(response.telemetry?.sentImages??'未记录')+'</td><td>'+escape(request.error??request.status)+'</td></tr>'
 }
 timeline+='</table></section>'
}
table+='</tbody></table>'
const styles='body{font:15px/1.65 system-ui;color:#213547;background:#edf2f6;margin:0}main{max-width:1450px;margin:auto;padding:24px}header,section{padding:24px;background:white;border:1px solid #d8e2e8;border-radius:12px;margin-bottom:20px}h1{font-size:28px;margin:0}h2{font-size:22px}a{color:#176389}nav{display:flex;gap:20px;flex-wrap:wrap}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{text-align:left;padding:10px;border-bottom:1px solid #dbe4eb;vertical-align:top}th{background:#edf3f7}.note{background:#fff5db;padding:12px;border-left:4px solid #cc9b28}.images{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:18px}.images article{border:1px solid #dbe4eb;border-radius:8px;padding:14px}.images img{width:100%;max-height:470px;object-fit:contain;background:#262b30}summary{cursor:pointer}small{color:#586d7c}@media(max-width:800px){main{padding:10px}header,section{padding:14px}table{font-size:12px}td,th{padding:5px}}'
const header='<header><h1>精简评审：结果与耗时对照</h1><p>已完成 '+current.length+' / 5 个模型 · ASTRA · Demo真实入口 · 每个结果保存后自动同步</p><p><b>旧版累计 '+duration(totalOld)+' → 本轮 '+duration(totalNew)+'；请求 '+oldCalls+' → '+newCalls+'</b></p><p class="note">速度与检出质量分开核对。旧版结果也是AI判断，数量相同、栏目相同不代表问题一致。机位准备阶段与联合核查的边界改变，比较整体及两段合计更可靠。请求耗时包含网络与服务端处理，不能直接当作纯推理。</p><nav><a href="report.html">结果</a><a href="timing-breakdown.html">逐次耗时</a><a href="request-images/index.html">逐次原图</a><a href="stage-timings.csv">下载阶段耗时CSV</a><a href="http://127.0.0.1:5174/">Demo</a></nav></header>'
await writeFile(directory+'/report.html','<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>精简评审实测对照</title><style>'+styles+'</style><main>'+header+'<section>'+table+'</section>'+sections+'</main></html>')
await writeFile(directory+'/timing-breakdown.html','<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>精简评审逐次耗时</title><style>'+styles+'</style><main>'+header+timeline+'</main></html>')
await writeFile(directory+'/report.md',markdown.join('\n'))
await writeFile(directory+'/stage-timings.csv','\ufeff'+timingRows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n'))
await writeRequestReplay(directory)
console.log('REPORT',directory+'/report.html',current.length,'models',duration(totalNew))
