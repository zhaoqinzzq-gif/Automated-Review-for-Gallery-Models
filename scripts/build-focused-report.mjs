import {readFile,writeFile} from 'node:fs/promises'
const directory=process.argv[2];if(!directory)throw new Error('Supply trial output folder')
const descriptions=[{prefix:'fe1e88e8',name:'武士',baseline:'18分50秒',expected:'双眼下缘',prior:'outputs/autonomous-trial-2026-10-13T08-12-31-629Z/fe1e88e8.json'}, {prefix:'fc9e7fa3',name:'恶魔',baseline:'旧记录有中断，不作耗时对比',expected:'刘海下',prior:'outputs/autonomous-recovery-2026-10-13T09-08-42-812Z/result.json'},{prefix:'82ee13fc',name:'双角色',baseline:'31分13秒',expected:'红发角色面部',prior:'outputs/autonomous-trial-2026-10-13T09-19-06-257Z/82ee13fc.json'}]
const metrics=JSON.parse(await readFile(directory+'/metrics.json','utf8'))
const escape=text=>String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let sections=''
for(const description of descriptions){
 const result=JSON.parse(await readFile(directory+'/'+description.prefix+'.json','utf8'));const prior=JSON.parse(await readFile(description.prior,'utf8'));const metric=metrics.find(item=>item.prefix===description.prefix)
 const issue=result.evaluation.issues.find(item=>item.region.includes(description.expected))
 const faceIndex=result.evaluation.localReview.targets.findIndex(target=>target.kind==='face'&&(description.prefix!=='82ee13fc'||/红发/.test(target.region)))
 const currentFace=result.evaluation.localReview.targets[faceIndex]
 const previousFace=prior.evaluation.localReview.targets.filter(target=>target.kind==='face')[description.prefix==='82ee13fc'?1:0]
 const figures=[['原完整流程选出的面部',previousFace?.screenshot?.detail],['试验流程选出的面部',currentFace?.screenshot?.detail],['试验自动保存的问题局部',issue?.screenshot?.detail]]
 let gallery=''
 for(const[index,[label,source]]of figures.entries()){if(!source)continue;const filename=description.prefix+'-comparison-'+index+'.jpg';await writeFile(directory+'/'+filename,Buffer.from(source.split(',')[1],'base64'));gallery+='<figure><a href="'+filename+'" target="_blank"><img src="'+filename+'" alt="'+escape(label)+'"></a><figcaption>'+escape(label)+'</figcaption></figure>'}
 const duration=Math.floor(metric.seconds/60)+'分'+Math.round(metric.seconds%60)+'秒'
 sections+='<section><h2>'+description.name+' <small>'+description.prefix+'</small></h2><p class="stats">本轮 '+duration+' · '+metric.calls+' 次请求　／　历史参考：'+description.baseline+'</p><p><b>自主发现：</b>'+escape(issue?.screenshot?.note)+'</p><div class="gallery">'+gallery+'</div><details><summary>取景状态与检查范围</summary><ul>'+metric.targets.map(target=>'<li>'+escape(target.region)+'：'+escape(target.visibility)+'，'+target.steps+'次取景反馈</li>').join('')+'</ul><p>completed 表示流程结束；partial 或 error 的区域仍保持需要审核，不等于已看全或正常。</p></details></section>'
}
const html='<!doctype html><html lang="zh"><meta charset="utf-8"><title>重点区域试验：机位与判断对比</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px/1.7 system-ui;background:#eef1f3;color:#1d2a34;margin:0}main{max-width:1280px;margin:auto;padding:26px}header,section{background:white;border:1px solid #d6dfe4;border-radius:12px;padding:22px;margin-bottom:22px}h1,h2{margin:0 0 12px}h1{font-size:26px}h2{font-size:21px}small{font-size:13px;color:#647581}.stats{color:#23546c;font-weight:600}.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}figure{margin:0}img{width:100%;height:330px;object-fit:contain;background:#24282e;border-radius:6px}figcaption{font-size:14px}details{margin-top:16px}.note{color:#795817;background:#fff7e5;padding:12px;border-radius:6px}@media(max-width:750px){.gallery{grid-template-columns:1fr}main{padding:12px}}</style><main><header><h1>重点区域试验：机位与判断对比</h1><p>找机位的算法、覆盖检查和调整预算保持原版；减少外围细节搜索，局部观察直接返回证据，不再另外逐区整理。</p><p>本轮三例的核心面部问题均被自主识别。正常单色球体：4次请求、约1分14秒，零问题。</p><p class="note">这不是同一时刻的随机A/B：供应商延迟、目标数量和动作不同，耗时仅作实测参考。双角色的一次手部取景输出被截断，仍保留错误和观察限制，未当作已看清。默认完整流程保留，未覆盖历史测评。</p></header>'+sections+'</main></html>'
await writeFile(directory+'/review.html',html);console.log(directory+'/review.html')
