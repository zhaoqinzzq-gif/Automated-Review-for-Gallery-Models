import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const {JSDOM}=await import(pathToFileURL(process.env.GEN3D_UI_TEST_RUNTIME))
const names=['src/index.css','src/workbench.css','src/workspace.css','src/workspaceTheme.css','src/workspaceInspection.css']
let css=(await Promise.all(names.map(n=>fs.readFile(path.join(root,n),'utf8')))).join('\n')
// Resolve custom properties for this offline CSS check: jsdom itself does not resolve var().
const values=Object.fromEntries([...css.matchAll(/(--[a-zA-Z\d-]+)\s*:\s*([^;}]+)/g)].map(m=>[m[1],m[2].trim()]))
css=css.replace(/var\((--[\w-]+)\)/g,(text,key)=>values[key]??text).replace(/^@import[^\n]*\n/gm,'')
const parsed=new JSDOM('<style>'+css+'</style>').window.document.styleSheets[0]
function matches(query,w,h){return query.split(',').some(part=>[...part.matchAll(/\((max|min)-(width|height):\s*(\d+)px\)/g)].every(([,bound,dimension,value])=>bound==='max'?(dimension==='width'?w:h)<=+value:(dimension==='width'?w:h)>=+value))}
function applicable(rules,w,h){return [...rules].map(rule=>rule.type===4?(matches(rule.conditionText,w,h)?applicable(rule.cssRules,w,h):''):rule.cssText).join('\n')}
const layout='<main class="workspace-app"><header class="workspace-topbar"></header><section class="workspace-shell"><aside class="workspace-sidebar"><header></header><nav class="workspace-model-list"></nav></aside><section class="workspace-selected"><article class="model-workspace"><header class="workspace-model-header"></header><div class="workspace-verdict"><b>判定原因</b><p>完整内容在评分详情中</p></div><div class="viewer-section-toolbar workspace-detail-toolbar"><div class="workspace-detail-tabs"><button role="tab" aria-selected="true">评分详情</button></div></div><div class="selected-model-layout with-details"><section class="selected-model-viewer"><section class="main-model-viewer"><header class="main-viewer-toolbar"></header><div class="main-model-stage"><div class="main-model-canvas"></div></div><p class="main-viewer-status"></p></section></section><aside class="model-inspector"><header class="inspector-heading"></header><section role="tabpanel" class="inspector-scroll"><section class="local-evidence-gallery"><article class="local-evidence-card"><div class="issue-evidence-panel"><div class="issue-evidence-grid"><figure><img></figure><figure><img></figure></div></div></article></section><div class="raw-evaluation-report"><pre>Report</pre></div></section></aside></div></article></section></section></main>'
const checks=[]
for(const [w,h]of [[1839,1344],[1440,900],[1280,720],[1100,800],[900,700],[390,844]]){
 const dom=new JSDOM('<style>'+applicable(parsed.cssRules,w,h)+'</style>'+layout),doc=dom.window.document
 const style=selector=>dom.window.getComputedStyle(doc.querySelector(selector))
 assert.equal(style('.workspace-app').display,'flex')
 assert.equal(style('.workspace-shell').minHeight,'0')
 assert.equal(style('.selected-model-layout').minHeight,'0')
 assert.equal(style('.model-inspector').overflow,'hidden')
 assert.equal(style('.inspector-scroll').overflowY,'auto')
 assert.equal(style('.inspector-scroll').minHeight,'0')
 assert.equal(style('.main-model-stage').minHeight,'0')
 assert.equal(style('.main-model-stage').height,'auto')
 assert.equal(style('.issue-evidence-panel').backgroundColor,'rgba(0, 0, 0, 0)')
 assert.equal(style('.raw-evaluation-report pre').maxHeight,'none','no second vertical scrollbar for reports')
 if(w>900&&h>600){assert.equal(style('.workspace-app').height,'100dvh');assert.equal(style('.workspace-app').overflow,'hidden');assert.equal(style('.workspace-sidebar').maxHeight,'none')}
 if(w<=1270){assert.equal(style('.model-inspector').position,'absolute');assert.equal(style('.selected-model-layout').gridTemplateColumns,'minmax(0,1fr)')}
 else {assert.equal(style('.model-inspector').position,'');assert(style('.selected-model-layout').gridTemplateColumns.includes('clamp('))}
 const pane=doc.querySelector('.model-inspector');pane.hidden=true;assert.equal(style('.model-inspector').display,'none')
 const tabs=doc.querySelector('.workspace-detail-toolbar');tabs.hidden=true;assert.equal(style('.workspace-detail-toolbar').display,'none')
 checks.push({width:w,height:h,mode:w<=1270?'overlay detail drawer':'side-by-side detail panel',independentDetailsScroll:true,flexMinHeightsValid:true,reportNestedScrollRemoved:true,evidenceSurfaceDark:true})
}
const report={checks,method:'offline actual stylesheet cascade at explicit responsive breakpoints with var substitution; no pixel layout or live browser claim',realNetworkCalls:0,realAiCalls:0}
const out=path.join(root,'.verification/workspace-inspector');await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'layout-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
