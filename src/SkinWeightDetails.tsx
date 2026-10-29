import type { RigInfo, SkinWeightAudit } from './skinWeightAudit.ts'
import { assessSkinQuality } from './skinWeightAudit.ts'
import { activeSkinWeightPolicy } from './skinWeightPolicy.ts'

/** Keep rig diagnostics inside model information, never as a new global banner/category. */
export function SkinWeightDetails({ rig, audit }: { rig?: RigInfo; audit?: SkinWeightAudit }) {
  // An unreadable current asset must not display old skeleton/clip counts as current facts.
  if (audit?.status === 'unavailable' && audit.source === 'unknown') return <details className="workspace-disclosure">
    <summary>骨骼与蒙皮 · 当前文件未完成读取</summary>
    <p>{audit.error || '无法读取当前源文件，不沿用旧蒙皮结论。'}</p>
  </details>
  if (!rig || !(rig.boneCount || rig.skinnedMeshCount || rig.animationCount)) return null
  const quality = audit ? assessSkinQuality(audit, activeSkinWeightPolicy?.minimum) : undefined
  return <details className="workspace-disclosure">
    <summary>骨骼与蒙皮 · {rig.boneCount} 根骨骼 · {rig.animationCount} 段动画</summary>
    <p>{rig.skinnedMeshCount} 个蒙皮网格，{rig.boundJointCount} 个绑定关节。没有动画片段不代表蒙皮不合格。</p>
    {rig.clips.length ? <ul>{rig.clips.map(clip => <li key={clip.index}>{clip.name} · {clip.duration.toFixed(2)} 秒 · {clip.tracks} 条轨道</li>)}</ul> : null}
    {audit?.status === 'ready' && quality?.score !== null && quality?.status !== 'unavailable' ? <>
      <p>源权重数值有效率：{((audit.numericalValidity ?? 0) * 100).toFixed(2)}% · 检查 {audit.vertexCount.toLocaleString()} 个顶点 · 数值异常 {audit.invalidVertices.toLocaleString()} 个。</p>
      <p>{quality?.quality ? `蒙皮判定：${quality.quality === 'good' ? '合格' : '不合格'}。仅在外观结论之后降级，不升级。` : '判定阈值尚未确认，当前只记录数据，不据此改变分类。'}</p>
      <p>数值有效不保证动作变形自然，也不证明左右骨骼或部位权重语义正确。</p>
      {audit.meshes.some(m => m.moreThanFourInfluenceVertices > 0 || (m.extraInfluenceSetVertices ?? 0) > 0) ? <p>包含查看器可能裁减的额外骨骼影响；当前预览可能不完全保留这些影响，不能把该显示差异当作源权重缺陷。</p> : null}
    </> : <p>{audit?.status === 'not_applicable' ? '该模型没有骨骼蒙皮权重，可能使用刚性或形变动画，不判定为坏蒙皮。' : audit?.error ?? '尚无源蒙皮检查记录，不能据此判好或坏。'}</p>}
  </details>
}
