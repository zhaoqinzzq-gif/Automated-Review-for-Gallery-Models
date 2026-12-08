import { skinWeightAuditVersion, type SkinWeightAudit, type SkinArmatureAudit } from './skinWeightAudit.ts'

export const skinHealthPolicyVersion = '2026-10-29-skin-health-100-v1' as const
export type SkinHealth = {
  unbound_vertex_ratio: number
  unnormalized_weight_ratio: number
  over_influenced_vertex_ratio: number
  isolated_bone_count: number
}
export type ArmatureHealth = {
  id: string
  bone_count: number
  skinned_vertex_total: number
  skin_health: SkinHealth
}
export type SkeletonHealth = {
  skin_health_by_armature?: ArmatureHealth[]
  skin_health?: SkinHealth
  bone_count?: number
  skinned_vertex_total?: number
}
export type SkinPenalty = { key: keyof SkinHealth; label: string; value: number; triggered: boolean; points: number }
export type ArmatureScore = { id: string; score: number; weight: number; weightBasis: 'vertices' | 'bones'; penalties: SkinPenalty[] }
export type SkinHealthAssessment = {
  version: typeof skinHealthPolicyVersion
  metric: 'skin_health_100'
  status: 'evaluated' | 'not_applicable' | 'unavailable'
  quality: 'good' | 'bad' | null
  score: number | null
  threshold: 95
  armatures: ArmatureScore[]
  reason?: string
}
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const ratio = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
function result(status: SkinHealthAssessment['status'], reason?: string): SkinHealthAssessment {
  return { version: skinHealthPolicyVersion, metric: 'skin_health_100', status, quality: null, score: null, threshold: 95, armatures: [], ...(reason ? { reason } : {}) }
}
/** Ratios are fractions [0,1], thresholds use strict >, and classification uses the unrounded score. */
export function scoreSkeletonHealth(skeleton?: SkeletonHealth): SkinHealthAssessment {
  if (!skeleton) return result('unavailable', '缺少四项蒙皮健康数据；不以旧数值有效率代替质量分。')
  const details = skeleton.skin_health_by_armature
  if (details !== undefined && !Array.isArray(details)) return result('unavailable', '骨架明细格式无效。')
  // An invalid detail must not silently fall back to a clean scene total.
  const entries: ArmatureHealth[] = details?.length ? details : skeleton.skin_health ? [{
    id: 'scene', bone_count: skeleton.bone_count!, skinned_vertex_total: skeleton.skinned_vertex_total!, skin_health: skeleton.skin_health,
  }] : []
  if (!entries.length) return result('unavailable', '缺少骨架明细及场景级蒙皮健康数据。')
  if (entries.length > 10000) return result('unavailable', '骨架数量超过本地检查预算。')
  const scored: ArmatureScore[] = [], ids = new Set<string>()
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) || !count(entry.bone_count) || !count(entry.skinned_vertex_total)) return result('unavailable', '骨架ID重复或顶点/骨骼数量无效。')
    ids.add(entry.id)
    const h = entry.skin_health
    if (!h || !ratio(h.unbound_vertex_ratio) || !ratio(h.unnormalized_weight_ratio) || !ratio(h.over_influenced_vertex_ratio)
      || !count(h.isolated_bone_count) || h.isolated_bone_count > entry.bone_count
      || (entry.skinned_vertex_total > 0 && entry.bone_count === 0)
      || (entry.skinned_vertex_total === 0 && (h.unbound_vertex_ratio !== 0 || h.unnormalized_weight_ratio !== 0 || h.over_influenced_vertex_ratio !== 0))) {
      return result('unavailable', '缺失指标或比例/计数无效；比例必须为0到1，而不是百分数。')
    }
    const penalties: SkinPenalty[] = [
      { key: 'unbound_vertex_ratio', label: '未绑定顶点', value: h.unbound_vertex_ratio, triggered: h.unbound_vertex_ratio > .01, points: h.unbound_vertex_ratio > .01 ? Math.min(60, h.unbound_vertex_ratio * 60) : 0 },
      { key: 'unnormalized_weight_ratio', label: '权重未归一', value: h.unnormalized_weight_ratio, triggered: h.unnormalized_weight_ratio > .02, points: h.unnormalized_weight_ratio > .02 ? Math.min(30, h.unnormalized_weight_ratio * 30) : 0 },
      { key: 'over_influenced_vertex_ratio', label: '超过4根骨骼影响', value: h.over_influenced_vertex_ratio, triggered: h.over_influenced_vertex_ratio > .02, points: h.over_influenced_vertex_ratio > .02 ? Math.min(15, h.over_influenced_vertex_ratio * 15) : 0 },
      { key: 'isolated_bone_count', label: '孤立骨骼', value: h.isolated_bone_count, triggered: entry.bone_count > 1 && h.isolated_bone_count > 0, points: entry.bone_count > 1 && h.isolated_bone_count > 0 ? Math.min(10, h.isolated_bone_count / entry.bone_count * 10) : 0 },
    ]
    scored.push({ id: entry.id, score: Math.max(0, 100 - penalties.reduce((sum, p) => sum + p.points, 0)),
      weight: entry.skinned_vertex_total || entry.bone_count, weightBasis: entry.skinned_vertex_total ? 'vertices' : 'bones', penalties })
  }
  const total = scored.reduce((sum, entry) => sum + entry.weight, 0)
  if (!Number.isSafeInteger(total)) return result('unavailable', '骨架权重总量超出安全范围。')
  if (!total) return result('not_applicable', '没有可评价骨骼或蒙皮顶点。')
  const score = scored.reduce((sum, entry) => sum + entry.score * entry.weight, 0) / total
  return { ...result('evaluated'), score, quality: score >= 95 ? 'good' : 'bad', armatures: scored }
}
/** Source audit adapter. Old records without complete counters remain unavailable until re-read. */
export function assessSkinHealth(audit?: SkinWeightAudit): SkinHealthAssessment {
  if (!audit) return result('unavailable', '尚无源蒙皮检查数据。')
  if (audit.version !== skinWeightAuditVersion) return result('unavailable', '源检查版本不兼容，请重新读取模型。')
  if (audit.status === 'not_applicable') return result('not_applicable', '无骨骼蒙皮，不加分也不扣分。')
  if (audit.status !== 'ready') return result('unavailable', audit.error || '源蒙皮读取未完成。')
  if (!audit.armatures?.length || !audit.meshes.length) return result('unavailable', '旧记录缺少完整四项指标，请重新读取源模型；不改写旧AI结果。')
  const assigned = new Set<string>(), entries: ArmatureHealth[] = []
  const meshes = new Map(audit.meshes.map(m => [m.id, m]))
  if (meshes.size !== audit.meshes.length) return result('unavailable', '蒙皮网格ID重复。')
  for (const arm of audit.armatures) {
    if (!arm || !Array.isArray(arm.meshIds)) return result('unavailable', '骨架归属信息缺失。')
    let vertices = 0, unbound = 0, unnormalized = 0, over = 0
    for (const id of arm.meshIds) {
      const m = meshes.get(id)
      if (!m || assigned.has(id)) return result('unavailable', '蒙皮网格归属缺失或重复。')
      assigned.add(id)
      if (!count(m.vertexCount) || m.checkedVertices !== m.vertexCount || !count(m.unboundVertices)
        || m.unboundVertices > m.vertexCount || !count(m.moreThanFourInfluenceVertices) || m.moreThanFourInfluenceVertices > m.vertexCount
        || !m.issues || !count(m.issues.unnormalized_weights) || m.issues.unnormalized_weights > m.vertexCount) return result('unavailable', '源权重检查计数不完整或无效。')
      // These defects are outside the agreed four penalties; never falsely label corrupt input good.
      if (m.bindingErrors.length || ['negative_weight', 'nonfinite_weight', 'invalid_joint', 'duplicate_joint'].some(k => m.issues[k as keyof typeof m.issues] !== 0)) {
        return result('unavailable', '源文件存在非法权重、骨骼索引或绑定表错误；四项公式不能完整覆盖，不输出合格结论。')
      }
      vertices += m.vertexCount; unbound += m.unboundVertices; unnormalized += m.issues.unnormalized_weights; over += m.moreThanFourInfluenceVertices
    }
    entries.push({ id: arm.id, bone_count: arm.boneCount, skinned_vertex_total: vertices, skin_health: {
      unbound_vertex_ratio: vertices ? unbound / vertices : 0,
      unnormalized_weight_ratio: vertices ? unnormalized / vertices : 0,
      over_influenced_vertex_ratio: vertices ? over / vertices : 0,
      isolated_bone_count: arm.isolatedBoneCount,
    } })
  }
  const totalVertices = entries.reduce((sum, entry) => sum + entry.skinned_vertex_total, 0)
  if (!count(totalVertices) || totalVertices !== audit.vertexCount) return result('unavailable', '源检查总顶点数与明细不一致。')
  if (assigned.size !== meshes.size) return result('unavailable', '部分蒙皮网格没有骨架归属。')
  return scoreSkeletonHealth({ skin_health_by_armature: entries })
}

/** A bone is isolated when it has no parent/child bone within its armature (not "unused by weights").
 * Non-bone transform nodes may bridge parent/child bones. Shared joints merge source skins. */
export function buildArmatureAudits(seeds: { id: string; meshIds: string[]; bones: string[] }[], parents: Map<string, string>): SkinArmatureAudit[] {
  const groups: { id: string; meshIds: Set<string>; bones: Set<string> }[] = []
  for (const seed of seeds) {
    const group = { id: seed.id, meshIds: new Set(seed.meshIds), bones: new Set(seed.bones) }
    for (let i = groups.length - 1; i >= 0; i--) if ([...groups[i].bones].some(b => group.bones.has(b))) {
      for (const b of groups[i].bones) group.bones.add(b)
      for (const m of groups[i].meshIds) group.meshIds.add(m)
      groups.splice(i, 1)
      // Groups are already disjoint, so one reverse pass handles transitive overlap.
    }
    groups.push(group)
  }
  return groups.map(group => {
    const connected = new Set<string>()
    for (const bone of group.bones) {
      const seen = new Set([bone]); let parent = parents.get(bone)
      while (parent !== undefined) {
        if (seen.has(parent)) throw Error('骨骼层级存在循环')
        seen.add(parent)
        if (group.bones.has(parent)) { connected.add(bone); connected.add(parent) }
        parent = parents.get(parent)
      }
    }
    return { id: group.id, meshIds: [...group.meshIds], boneCount: group.bones.size, isolatedBoneCount: group.bones.size - connected.size }
  })
}
