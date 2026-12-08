import { outlineStatusLabels } from './outlineObservation'
import { appealFormulaVersion } from './appealFormula'
import type { GalleryEvaluation } from './galleryEvaluation'
import { IssueEvidencePanel } from './IssueEvidencePanel'
import type { SelectModelEvidence } from './ModelViewer'
import './appealScoreDetails.css'
const number = (n: number) => Number(n.toFixed(6)).toString()
export function AppealScoreDetails({ evaluation, onSelectEvidence }: { evaluation: GalleryEvaluation; onSelectEvidence?: SelectModelEvidence }) {
  const b=evaluation.appealScoreBreakdown
  if (!b) return <p className="appeal-history-note">历史评分：保留原AI吸引力，未按新公式重算。再次测评后才会生成计分明细。</p>
  const currentFormula=b.version===appealFormulaVersion
  const proof = (findingId: string) => {
    const finding=evaluation.policyDecision?.findings.find(f=>f.findingId===findingId)
    const issue=evaluation.issues.find(i=>i.region===finding?.region && i.screenshot?.note===finding?.summary)
    const concern=evaluation.autonomousReview?.concerns.find(i=>i.region===finding?.region && i.summary===finding?.summary)
    return {finding,screenshot:b.evidenceFrames.find(frame=>frame.id===finding?.frameId&&frame.targetId===finding?.targetId)?.screenshot??issue?.screenshot??concern?.screenshot}
  }
  return <section className="appeal-breakdown" aria-label="展示吸引力计分明细">
    <h3>展示吸引力怎么算</h3>
    {!currentFormula?<p className="appeal-history-note">此报告按生成时的旧公式 {b.version} 保存，下面是原计分明细；没有用当前新档位自动重算。再次测评才使用最新规则。</p>:null}
    <p>沿用原有五维；AI核验图片中的问题，本地读取模型数据，程序按固定表扣分。AI不再提供整体吸引力分。</p>
    <div className="appeal-table-wrap"><table><thead><tr><th>原有维度</th><th>原五维分</th><th>权重</th><th>加权贡献</th></tr></thead><tbody>{b.dimensions.map(d=><tr key={d.key}><th scope="row">{d.label}</th><td>{number(d.value)}</td><td>{number(d.weight*100)}%</td><td>{number(d.contribution)}</td></tr>)}</tbody></table></div>
    <p className="appeal-equation">{number(b.weightedBase)}{b.baseMultiplier!==1?<> × {number(b.baseMultiplier)}</>:null}{b.colorAdjustment.value!==0?<> {b.colorAdjustment.value<0?'−':'+'} {number(Math.abs(b.colorAdjustment.value))}</>:null} − {number(b.totalPenalty)} = <strong>{number(b.finalScore)}</strong>{b.finalScore!==b.unclampedScore?<span>（计算原值 {number(b.unclampedScore)}，限制在0～1）</span>:null}</p>
    <p>颜色资源检查：{b.colorAdjustment.reason}</p>
    <p>基础项沿用已有五维，不增加第二套AI评分。正常颜色资源不加分，确认缺少有效颜色表达只扣0.4一次；下方逐笔列出问题、证据和来源，同一损伤组不重复扣，同类问题只扣最高档一次。“原样可接受”的真实瑕疵仍按轻微/一般/严重档扣分。已确认命中硬拒绝的问题使用0.40～0.55的专用重扣档，即使原观察只写一般程度也不会继续轻扣；不另叠加同一问题的一般扣分。硬拒绝条件仍独立生效。</p>
    <details><summary>五维来源与参与审核的全局图</summary>{b.dimensions.map(d=><div key={d.key}><b>{d.label}：</b>{d.reason}<small>证据：{d.frameIds.join('、')}</small>{d.frameIds.map((id,index)=>{const frame=b.evidenceFrames.find(f=>f.id===id);return frame?<IssueEvidencePanel key={id} issue={{region:d.label+' · '+id,screenshot:frame.screenshot}} index={index} onSelectEvidence={onSelectEvidence}/>:null})}</div>)}</details>
    {evaluation.policyDecision?.assessment?.assessmentConflicts?.length?<section role="note"><h4>判断存在冲突，已保留结果供人工审核</h4><ul>{evaluation.policyDecision.assessment.assessmentConflicts.map((c,i)=><li key={i}>{c.findingId}：{c.message}（原分类：{c.originalDisposition}；证据：{c.frameId}）</li>)}</ul></section>:null}
    {evaluation.outlineObservations?.length?<section aria-label="轮廓线附带观察"><h4>轮廓线附带观察（仅使用已有图片）</h4><p>轻微怀疑／不确定不扣分、不单独进入人工审核；严重怀疑未确认，固定扣0.03；确认项按对应严重档。硬拒绝仍需独立的不可接受影响依据。已有其他问题的同组/同类扣分可能吸收本项，以实际扣分明细为准。</p>{evaluation.outlineObservations.map(o=><article key={o.groupId}><b>{o.region} · {outlineStatusLabels[o.status]}</b><p>{o.reason}</p><ul>{o.evidence.map(e=><li key={e.frameId+'/'+e.channel}>{e.frameId} / {e.channel}：{e.observation}</li>)}</ul><details><summary>查看已引用的原图（不新增拍照）</summary>{o.evidence.map((e,i)=>{const frame=b.evidenceFrames.find(f=>f.id===e.frameId);return frame?<IssueEvidencePanel key={e.frameId+'/'+e.channel} issue={{region:o.region+' · '+e.frameId,screenshot:{...frame.screenshot,comparison:e.channel,defectBounds:undefined,note:e.observation}}} index={i} onSelectEvidence={onSelectEvidence}/>:null})}</details></article>)}</section>:null}
    <h4>实际扣分</h4>
    {!b.deductions.length?<p>本轮没有符合固定扣分条件的问题或严重怀疑项。</p>:b.deductions.map((d,index)=><article key={d.code} className="appeal-deduction"><header><b>{d.label}</b><strong>−{number(d.points)}</strong></header><p>{d.reason}</p>{d.hardReject?<small>已命中硬拒绝 · 规则：{d.hardRuleCode}{d.originalSeverity?' · 原观察程度：'+d.originalSeverity:''}</small>:null}<small>{d.source==='local_resource'?'问题来源：本地模型数据检测':'问题来源：AI图像核验'}；扣分数值由程序固定规则确定</small>{d.findingIds.map(id=>{const {finding,screenshot}=proof(id);return <div key={id}><small>问题：{id} · {finding?.region} · 证据：{finding?.frameId}</small>{screenshot?<IssueEvidencePanel issue={{region:finding?.region??id,screenshot}} index={index} onSelectEvidence={onSelectEvidence}/>:null}</div>})}</article>)}
    {b.excluded.length?<details><summary>未扣分及去重说明（{b.excluded.length}项）</summary><ul>{b.excluded.map((e,i)=><li key={i}>{e.findingId}：{e.reason}（{e.frameId}）</li>)}</ul></details>:null}
    <details><summary>规则版本</summary><p>公式版本：{b.version}。最终吸引力完全由程序计算，不接收AI整体吸引力估计。</p></details>
  </section>
}
