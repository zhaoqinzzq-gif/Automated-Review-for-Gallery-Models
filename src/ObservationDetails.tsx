import type { GalleryEvaluation } from './galleryEvaluation'
import { FeatureReviewDetails } from './FeatureReviewDetails'

export function ObservationDetails({ evaluation }: { evaluation: GalleryEvaluation }) {
  return <>
    {evaluation.localReview ? <div className="observation-records">
      {evaluation.autonomousReview?.observations.map((trace) => <details key={'open-' + trace.targetId}><summary>{trace.region} · 自主观察 {trace.steps.length} 轮</summary>
        {trace.steps.map((step, index) => <div key={index}><p style={{ whiteSpace: 'pre-wrap' }}>{step.analysis}</p>{step.nextView ? <p>补拍目的：{step.nextView.reason}</p> : null}{step.executionError ? <p>补拍失败：{step.executionError}</p> : null}</div>)}
        {trace.error ? <p>{trace.error}</p> : null}
      </details>)}
      {evaluation.localReview.targets.map((target) => <p key={target.id}>
        {target.region}：{(target.finding?.visibility ?? target.visibilityReview?.status) === 'sufficient' ? '关键特征可见' : (target.finding?.visibility ?? target.visibilityReview?.status) === 'partial' ? '部分特征被遮挡或无法核实' : (target.finding?.visibility ?? target.visibilityReview?.status) === 'unobservable' ? '无法有效观察' : '未完成可见性核查'}；
        {target.finding?.result === 'confirmed' ? '确认问题' : target.finding?.result === 'not_confirmed' ? '未确认问题' : '待确认'}。
        {target.adjustmentNote ?? '使用初始局部机位。'}
      </p>)}
      {evaluation.localReview.targets.map((target) => <FeatureReviewDetails key={`features-${target.id}`} target={target} />)}
      {evaluation.localReview.targets.filter((target) => target.visibilityReview).map((target) => <details key={`visibility-${target.id}`}>
        <summary>{target.region} · 取景反馈 {target.visibilityReview!.steps.length} 次 · {target.visibilityReview!.status === 'sufficient' ? '目标可观察' : '观察未完整'}</summary>
        {target.computedView ? <p>程序机位：采样 {target.computedView.sampledSurfaceCount} 个表面点，评估 {target.computedView.candidateCount} 个方向；{target.computedView.status === 'ready' ? '已选择较完整的自适应机位' : target.computedView.status === 'partial' ? '仅找到部分覆盖机位' : '未找到可靠机位'}。{target.computedView.reason}</p> : null}
        <p>观察目标：{target.visibilityReview!.goal}</p>
        {target.visibilityReview!.steps.map((step, index) => <p key={index}>
          {index + 1}. {step.outcomeReason} {step.missing ? `尚未看清：${step.missing}。` : ''}
          {step.coverage?.length ? `关键覆盖：${step.coverage.map((item) => `${item.part}${item.state === 'visible' ? '已看清' : item.state === 'not_applicable' ? '不适用' : item.state === 'occluded' ? '被遮挡' : '不可读'}`).join('、')}。` : ''}
          {step.action === 'move' ? `下一动作希望露出：${step.expectedReveal}。` : ''}{step.executionError}
        </p>)}
        <p>{target.visibilityReview!.stopReason}</p>
      </details>)}
    </div> : null}
  </>
}
