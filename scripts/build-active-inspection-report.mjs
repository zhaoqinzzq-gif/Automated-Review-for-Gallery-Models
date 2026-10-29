import { readFile, writeFile, readdir, access } from 'node:fs/promises'
import path from 'node:path'
const folders = process.argv.slice(2)
if (!folders.length) throw new Error('Supply trial directories')
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (symbol) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol])
const panels = []
const displayed = new Set()
for (const directory of folders.toReversed()) {
  for (const caseName of await readdir(directory)) {
    const folder = path.join(directory, caseName)
    let history = []
    let result
    try { history = JSON.parse(await readFile(path.join(folder, 'history.json'), 'utf8')) } catch {}
    try { result = JSON.parse(await readFile(path.join(folder, 'result.json'), 'utf8')) } catch {}
    if (displayed.has(caseName)) continue
    if (result) displayed.add(caseName)
    const imagePath = (frame, channel) => '/' + path.join(folder, `${frame}-${channel}.jpg`).replaceAll('\\', '/')
    const findings = result?.findings ?? []
    const confirmed = findings.filter((finding) => finding.status === 'confirmed')
    const cards = []
    for (const finding of confirmed) {
      const pictures = []
      for (const evidence of finding.evidence) {
        try { await access(path.join(folder, `${evidence.frame}-${evidence.channel}.jpg`)) } catch { continue }
        pictures.push(`<figure><canvas data-src="${escape(imagePath(evidence.frame, evidence.channel))}" data-bounds="${escape(JSON.stringify(evidence.bounds))}"></canvas><figcaption>${escape(evidence.frame)} / ${escape(evidence.channel)} · <a href="${escape(imagePath(evidence.frame, evidence.channel))}">原图</a></figcaption></figure>`)
      }
      cards.push(`<article><p>${escape(finding.summary)}</p><div class="pictures">${pictures.join('')}</div><small>AI 考虑的替代解释：${escape(finding.alternative)}</small></article>`)
    }
    const steps = []
    for (const entry of history) {
      const pictures = []
      if (entry.returnedFrame) for (const channel of ['detail', 'baseColor', 'geometry', 'withoutNormal', 'normalOnly']) {
        try { await access(path.join(folder, `${entry.returnedFrame}-${channel}.jpg`)) } catch { continue }
        pictures.push(`<figure><a href="${escape(imagePath(entry.returnedFrame, channel))}"><img loading="lazy" src="${escape(imagePath(entry.returnedFrame, channel))}"></a><figcaption>${escape(entry.returnedFrame)} / ${channel}</figcaption></figure>`)
      }
      steps.push(`<details><summary>步骤 ${entry.step}：${escape(entry.result.action.reason)}</summary><p>动作前观察：${escape(entry.result.observation)}</p><pre>${escape(JSON.stringify(entry.result.action, null, 2))}</pre>${entry.error ? `<p>执行失败：${escape(entry.error)}</p>` : ''}<div class="pictures">${pictures.join('')}</div></details>`)
    }
    panels.push(`<section><h2>${escape(caseName)}</h2><p>${result ? `AI 最终声称确认 ${confirmed.length} 个问题（尚非人工验收结论）` : '运行未完成或失败，不算检测通过'}</p>${cards.join('')}<p>覆盖范围：${escape(result?.coverage)}</p><details><summary>完整操作记录 (${history.length} 步)</summary>${steps.join('')}</details><a href="/${escape(folder.replaceAll('\\', '/'))}/history.json">原始记录</a></section>`)
  }
}
const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>主动观察实测</title><style>body{font:16px system-ui;margin:28px auto;max-width:1400px;background:#edf0f3;color:#19232d}section,article{background:white;padding:20px;margin:18px 0;border-radius:10px}h1{font-size:26px}.pictures{display:flex;flex-wrap:wrap;gap:14px}figure{margin:0;max-width:430px}img,canvas{max-width:100%;max-height:420px}figcaption,small{font-size:13px;color:#566}details{padding:12px;border-top:1px solid #ddd}summary{cursor:pointer}pre{white-space:pre-wrap}</style><h1>主动观察实测 · 与正式 Demo 评分隔离</h1><p>AI 自主选择表面点、机位、缩放和显示通道；最多 8 次动作。不提供旧机位和已知缺陷。问题卡片仅表示 AI 本次声称确认的问题；是否命中原目标需另行核验。未确认问题不代表资产正常。</p>${panels.join('')}<script>for(const canvas of document.querySelectorAll('canvas')){const picture=new Image();picture.onload=()=>{const[left,top,width,height]=JSON.parse(canvas.dataset.bounds);canvas.width=Math.round(width*picture.width);canvas.height=Math.round(height*picture.height);canvas.getContext('2d').drawImage(picture,left*picture.width,top*picture.height,width*picture.width,height*picture.height,0,0,canvas.width,canvas.height)};picture.src=canvas.dataset.src}</script></html>`
await writeFile('outputs/active-inspection-report.html', html)
console.log('outputs/active-inspection-report.html')
