import type { LocalInspectionEvidence } from './localInspection'
import { observationsToResolve } from './independentObservation'

export function FeatureReviewDetails({ target }: { target: LocalInspectionEvidence }) {
  const observations = observationsToResolve(target.independentObservations ?? [])
  if (!target.features?.length && !observations.length) return null
  return <details><summary>{target.region} · {target.features?.length ?? 0} 项特写{observations.length ? ` · ${observations.length} 项独立观察核对` : ''}</summary>
    {(target.finding?.hypotheses ?? target.initialFinding?.hypotheses ?? []).map((hypothesis) => {
      const result = target.finding?.hypothesisResults?.find((item) => item.hypothesisId === hypothesis.id)
      return <details key={hypothesis.id}>
        <summary>验证问题：{hypothesis.question} · {result?.result === 'confirmed' ? '确认' : result?.result === 'dismissed' ? '排除' : '待确认'}</summary>
        <p>可见线索：{hypothesis.visibleSignal}</p><p>替代解释：{hypothesis.alternative}</p>
        <p>支持缺陷的条件：{hypothesis.supportsDefect}</p><p>排除缺陷的条件：{hypothesis.supportsAlternative}</p>
        <p>实际验证：{result?.evidence ?? '尚未完成'} {result?.alternativeCheck}</p>
      </details>
    })}
    <small>{observations.length ? '颜色与形体先独立观察，再逐项核对；这些是视觉判断，不是网格测量。' : '历史标记为 AI 视觉估计，不是网格测量；橙色为颜色边界，蓝色为形体边界。'}</small>
    {observations.map((observation) => {
      const resolution = target.finding?.observationResolutions?.find((entry) => entry.observationId === observation.id)
      return <details key={observation.id}>
        <summary>{observation.channel === 'baseColor' ? '颜色' : '形体'} · {observation.name} · {resolution?.result === 'confirmed' ? '确认问题' : resolution?.result === 'explained' ? '已解释' : '待核对'}</summary>
        <p>独立所见：{observation.description}</p>
        <p>核对依据：{resolution?.explanation ?? '尚未完成逐项核对。'}</p>
        {resolution ? <p>替代解释：{resolution.alternativeExplanation}</p> : null}
      </details>
    })}
    {(target.features ?? []).map((feature) => {
      const check = target.finding?.boundaryChecks?.find((entry) => entry.featureId === feature.id)
      const screenshot = feature.screenshot
      return <div key={feature.id}>
        <p>{feature.name}：{check?.result === 'confirmed' ? '确认问题' : check?.result === 'not_confirmed' ? '未确认问题' : '待确认'}。{check?.observation ?? screenshot?.note}</p>
        {check ? <p>替代解释核对：{check.alternativeExplanation}</p> : null}
        {check && screenshot?.status === 'ready' ? <div className="issue-evidence-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          {[{ label: '颜色边界', source: screenshot.baseColor, points: check.colorTrace, color: '#ff8b32' }, { label: check.reliefChannel === 'normalOnly' ? '保留法线的形体边界' : '几何边界', source: screenshot[check.reliefChannel], points: check.reliefTrace, color: '#20bcff' }].map((panel) => <figure key={panel.label}>
            <div style={{ position: 'relative' }}>
              <img src={panel.source} alt={`${feature.name} ${panel.label}`} style={{ width: '100%', height: 'auto', maxHeight: 'none', display: 'block' }} loading="lazy" />
              {!feature.observationIds?.length ? <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} aria-hidden="true">
                <polyline fill="none" stroke={panel.color} strokeWidth="2" vectorEffect="non-scaling-stroke" points={panel.points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ')} />
              </svg> : null}
            </div><figcaption>{panel.label} · {feature.observationIds?.length ? '同机位对照' : 'AI 估计'}</figcaption>
          </figure>)}
        </div> : null}
      </div>
    })}
  </details>
}
