import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'vite'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'.verification','appeal-ui')
await fs.mkdir(out,{recursive:true})
await build({root,configFile:false,publicDir:false,logLevel:'silent',plugins:[{name:'offline-agent',enforce:'pre',resolveId(id){if(id==='./agentApi')return '\0agent'},load(id){if(id==='\0agent')return 'export function agentUrl(path){return path}'}}],build:{ssr:path.join(root,'src/AppealScoreDetails.tsx'),outDir:out,emptyOutDir:false,rollupOptions:{output:{entryFileNames:'details.mjs'}}}})
const {AppealScoreDetails}=await import(pathToFileURL(path.join(out,'details.mjs')).href)
const example=JSON.parse(await fs.readFile(path.join(root,'scripts/fixtures/appeal-formula-example.json'),'utf8'));const original=JSON.stringify(example)
const html=renderToStaticMarkup(React.createElement(AppealScoreDetails,{evaluation:example}))
for(const text of ['展示吸引力怎么算','0.9502','0.9102','20%','24%','18%','−0.04','贴图模糊','fixture-blur','global-front','不接收AI整体吸引力估计','缺少有效颜色表达只扣0.4一次','专用重扣档'])assert(html.includes(text),'Missing visible breakdown '+text)
assert.equal(JSON.stringify(example),original)
assert(html.includes('查看问题证据图'),'evidence must be openable, not just an ID')
const old={appealScore:.91,issues:[]};const oldBefore=JSON.stringify(old);const historical=renderToStaticMarkup(React.createElement(AppealScoreDetails,{evaluation:old}));assert(historical.includes('历史评分'));assert(historical.includes('未按新公式重算'));assert.equal(JSON.stringify(old),oldBefore)
await fs.writeFile(path.join(out,'breakdown.html'),html);console.log('PASS score details display actual formula, original dimensions, evidence IDs and no AI appeal estimate; history is explicitly unchanged.')

const conflictExample=structuredClone(example);conflictExample.policyDecision.assessment={assessmentConflicts:[{findingId:'fixture-blur',message:'汇总与原观察冲突，保留证据',originalDisposition:'acceptable_cosmetic',frameId:'global-front'}]};const conflictHtml=renderToStaticMarkup(React.createElement(AppealScoreDetails,{evaluation:conflictExample}));assert(conflictHtml.includes('判断存在冲突，已保留结果供人工审核'));assert(conflictHtml.includes('汇总与原观察冲突'));assert(conflictHtml.includes('生成时的旧公式'));
console.log('PASS conflict warning is visible, and older formula reports are explicitly labelled without recalculating history.')

const outlineExample=structuredClone(example)
outlineExample.outlineObservations=[{groupId:'chin',region:'下巴轮廓',status:'strong_suspicion',category:'texture_misalignment',reason:'重复边界明显但尚未排除设计线，未确认',evidence:[{frameId:'global-front',channel:'detail',observation:'下巴内侧色线'}]},{groupId:'hair',region:'头发边缘',status:'uncertain',category:'texture_projection_damage',reason:'线条性质不确定',evidence:[{frameId:'global-front',channel:'detail',observation:'发束暗线'}]}]
const outlineHtml=renderToStaticMarkup(React.createElement(AppealScoreDetails,{evaluation:outlineExample}))
for(const text of ['严重怀疑（未确认）','轻微怀疑／不确定','固定扣0.03','不单独进入人工审核','不新增拍照','global-front','下巴内侧色线'])assert(outlineHtml.includes(text),text)
console.log('PASS outline states, no-penalty uncertainty and original image references are rendered without creating evidence.')
