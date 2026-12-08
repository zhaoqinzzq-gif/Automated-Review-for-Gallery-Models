import type { RigInfo, SkinWeightAudit } from './skinWeightAudit.ts'
import { assessSkinHealth } from './skinHealthScore.ts'

/** Local development copy: keep the score inside model information, not a new global category. */
export function SkinWeightDetails({ rig, audit }: { rig?: RigInfo; audit?: SkinWeightAudit }) {
  if (audit?.status === 'unavailable' && audit.source === 'unknown') return <details className="workspace-disclosure">
    <summary>骨骼与蒙皮 · 当前文件未完成读取</summary>
    <p>{audit.error || '无法读取当前源文件，不沿用旧蒙皮结论。'}</p>
  </details>
  if (!rig || !(rig.boneCount || rig.skinnedMeshCount || rig.animationCount)) return null
  const quality = assessSkinHealth(audit)
  return <details className="workspace-disclosure">
    <summary>骨骼与蒙皮 · {rig.boneCount} 根骨骼 · {rig.animationCount} 段动画</summary>
    <p>{rig.skinnedMeshCount} 个蒙皮网格，{rig.boundJointCount} 个绑定关节。骨架或动画预设本身不加减分；没有动画片段不代表蒙皮不合格。</p>
    {rig.clips.length ? <ul>{rig.clips.map(clip => <li key={clip.index}>{clip.name} · {clip.duration.toFixed(2)} 秒 · {clip.tracks} 条轨道</li>)}</ul> : null}
    {quality.status === 'evaluated' && quality.score !== null ? <>
      <p><strong>蒙皮权重质量分：{quality.score.toFixed(4)} / 100 · {quality.quality === 'good' ? '合格' : '不合格'}</strong></p>
      <p>从100分扣分，≥95分合格，使用未四舍五入的分值判定。只在原外观结论之后降一级，好蒙皮不升级。</p>
      {quality.armatures.map(arm => <details key={arm.id}>
        <summary>{arm.id} · {arm.score.toFixed(4)} 分 · 汇总权重 {arm.weight}（{arm.weightBasis === 'vertices' ? '蒙皮顶点' : '骨骼数回退'}）</summary>
        <ul>{arm.penalties.map(p => <li key={p.key}>{p.label}：{p.key === 'isolated_bone_count' ? `${p.value} 根` : `${(p.value * 100).toFixed(3)}%`} · {p.triggered ? `扣 ${p.points.toFixed(4)} 分` : '未触发扣分'}</li>)}</ul>
      </details>)}
    </> : <p>{quality.reason || '尚无完整源蒙皮指标，不能据此判好或坏。'} 不改变原外观分类。</p>}
    {audit?.status === 'ready' && audit.numericalValidity !== null ? <p>源权重数值有效率（独立诊断，不是质量分）：{(audit.numericalValidity * 100).toFixed(2)}% · 检查 {audit.vertexCount.toLocaleString()} 个顶点 · 数值异常 {audit.invalidVertices.toLocaleString()} 个。</p> : null}
    <p>孤立骨骼按同一骨架内无骨骼父子连接统计，不把未参与赋权的辅助骨骼直接当成孤立。未绑定顶点按无有效正权重统计，一顶点仅计一次。</p>
    <p>本规则评价四项客观指标，不保证左右骨骼语义正确或动作变形自然；不自动修改源权重。</p>
    {audit?.meshes.some(m => m.moreThanFourInfluenceVertices > 0 || (m.extraInfluenceSetVertices ?? 0) > 0) ? <p>存在额外影响组，评分读取源文件完整权重；预览可能裁减影响，不以裁减后的值打分。</p> : null}
  </details>
}
