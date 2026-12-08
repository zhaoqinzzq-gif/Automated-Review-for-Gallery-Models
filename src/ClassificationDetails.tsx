import { minimumPassAppeal } from './admissionPolicy'
import { acceptabilityLabels, asIsDecisionLabels, type AsIsClassification } from './asIsClassification'

export function ClassificationDetails({ classification }: { classification: AsIsClassification }) {
  const c = classification
  return <details className="policy-details current-policy-details">
    <summary>当前规则依据 · {c.profile === 'low_poly' ? '低模' : c.profile === 'unknown' ? '面数待确认' : '常规模型'} · {c.triangleCount?.toLocaleString() ?? '未知'} 三角面</summary>
    <p>分类规则 {c.version} · 只使用当前保存结果中的实际观察。原始分类：{c.originalDecision in asIsDecisionLabels ? asIsDecisionLabels[c.originalDecision as keyof typeof asIsDecisionLabels] : c.originalDecision}。</p>
    <p>本次判断依据：{c.observedRegionCount} 个有观察记录的区域、{c.observedPartCount} 项局部质量观察。结论限于已见部分，不代表检查过所有隐藏面。</p>
    <p><b>展示吸引力门槛：</b>{c.appeal?.reason ?? `门槛说明待同步，当前要求展示吸引力大于等于 ${minimumPassAppeal}。`}</p>
    <p><b>本地材质资源：</b>{c.material?.reason ?? '本地材质资源信息待同步。'}</p>
    {c.materialResources ? <p>文件定义的图片 {c.materialResources.imageCount} 个 · 颜色贴图 {c.materialResources.colorTextureCount} 个 · 辅助贴图 {c.materialResources.auxiliaryTextureCount} 个 · 未绑定纹理 {c.materialResources.unboundTextureCount} 个</p> : null}
    <ul>{c.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>
    {c.findings.length > 0 ? <>
      <b>按原样接受度处理观察项</b><p>“原样可接受”不代表没有问题或免扣分。已确认瑕疵的固定扣分请查看评分详情。</p>
      <ul>{c.findings.map((f, index) => <li key={`${f.findingId}-${index}`}>
        <strong>{f.region} · {acceptabilityLabels[f.acceptability]}</strong> — {f.summary}<br />
        {f.reason}<br /><small>存在置信度：{f.confidence === null ? '未知' : f.confidence.toFixed(2)}（不代表严重程度） · 依据：{f.findingId} / {f.frameId || '无有效机位'}</small>
      </li>)}</ul>
    </> : <p>已见部分没有记录确认缺陷；未观察部分不作正常或异常推断。</p>}
    {c.candidateAssessments.length > 0 ? <>
      <b>已保存的结构候选判断（不是自动缺陷）</b>
      <ul>{c.candidateAssessments.map((candidate, index) => <li key={candidate.candidateId + index}>
        {candidate.candidateId} · {({ intentional_design: '设计开口', confirmed_defect: '确认缺损', unresolved: '仍待确认' })[candidate.status]}：{candidate.reason}
      </li>)}</ul>
    </> : null}
    {c.incompleteReasons.length > 0 ? <details className="coverage-gaps"><summary>观察日志（{c.incompleteReasons.length} 项范围或执行记录）</summary>
      <p>这些范围和执行记录不参与质量降级，不触发补检。</p>
      <ul>{c.incompleteReasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>
    </details> : null}
  </details>
}
