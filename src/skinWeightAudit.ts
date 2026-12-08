/** Local numerical audit only. It cannot prove natural deformation or semantic bone assignment. */
export type RigInfo = { boneCount: number; boundJointCount: number; skinnedMeshCount: number; animationCount: number; clips: Array<{index: number; name: string; duration: number; tracks: number}> }
export const skinWeightAuditVersion = '2026-10-28-source-skin-weights-v1'
export type SkinWeightIssue = 'missing_weights' | 'invalid_joint' | 'negative_weight' | 'nonfinite_weight' | 'zero_weight_sum' | 'unnormalized_weights' | 'duplicate_joint'
export type SkinArmatureAudit = { id: string; meshIds: string[]; boneCount: number; isolatedBoneCount: number }
export type SkinWeightMeshAudit = {
  unboundVertices?: number
  id: string
  source: 'gltf_accessor' | 'fbx_cluster'
  vertexCount: number
  checkedVertices: number
  invalidVertices: number
  jointCount: number
  maxInfluences: number
  extraInfluenceSetVertices?: number
  moreThanFourInfluenceVertices: number
  issues: Record<SkinWeightIssue, number>
  bindingErrors: string[]
}
export type SkinWeightAudit = {
  version: typeof skinWeightAuditVersion
  status: 'ready' | 'not_applicable' | 'unavailable'
  source: 'gltf_accessor' | 'fbx_cluster' | 'unknown'
  armatures?: SkinArmatureAudit[]
  meshes: SkinWeightMeshAudit[]
  vertexCount: number
  invalidVertices: number
  numericalValidity: number | null
  limitations: string[]
  error?: string
}
export type WeightInfluence = { joint: number; weight: number }
// Floating point / quantized storage tolerance, NOT the still-unconfirmed quality threshold.
export const weightSumTolerance = 0.0001
export function auditWeightMesh(input: {
  id: string; source: SkinWeightMeshAudit['source']; vertexCount: number; jointCount: number
  influences(vertex: number): readonly WeightInfluence[] | null
  bindingErrors?: string[]
  sumTolerance?: number | ((values: readonly WeightInfluence[]) => number)
}): SkinWeightMeshAudit {
  if (!Number.isSafeInteger(input.vertexCount) || input.vertexCount < 0 || input.vertexCount > 10_000_000) throw Error('蒙皮顶点数量无效或超过本地检查预算')
  const result: SkinWeightMeshAudit = {
    id: input.id, source: input.source, vertexCount: input.vertexCount, checkedVertices: 0,
    invalidVertices: 0, unboundVertices: 0, jointCount: input.jointCount, maxInfluences: 0, moreThanFourInfluenceVertices: 0,
    issues: { missing_weights: 0, invalid_joint: 0, negative_weight: 0, nonfinite_weight: 0, zero_weight_sum: 0, unnormalized_weights: 0, duplicate_joint: 0 },
    bindingErrors: [...(input.bindingErrors ?? [])],
  }
  for (let vertex = 0; vertex < input.vertexCount; vertex++) {
    const values = input.influences(vertex)
    const bad = new Set<SkinWeightIssue>()
    let sum = 0
    const activeJoints = new Set<number>()
    if (!values?.length) bad.add('missing_weights')
    for (const { joint, weight } of values ?? []) {
      if (!Number.isFinite(weight)) { bad.add('nonfinite_weight'); continue }
      if (weight < 0) bad.add('negative_weight')
      sum += weight
      // Padding entries with zero weight do not affect the deformation.
      if (weight > 0) {
        if (!Number.isInteger(joint) || joint < 0 || joint >= input.jointCount) bad.add('invalid_joint')
        else { if (activeJoints.has(joint)) bad.add('duplicate_joint'); activeJoints.add(joint) }
      }
    }
    if (!(sum > 0)) bad.add('zero_weight_sum')
    else {
      const tolerance = typeof input.sumTolerance === 'function' ? input.sumTolerance(values ?? []) : input.sumTolerance ?? weightSumTolerance
      if (Math.abs(sum - 1) > tolerance) bad.add('unnormalized_weights')
    }
    if (!activeJoints.size) result.unboundVertices!++
    result.checkedVertices++
    if (bad.size || result.bindingErrors.length) result.invalidVertices++
    for (const issue of bad) result.issues[issue]++
    result.maxInfluences = Math.max(result.maxInfluences, activeJoints.size)
    if (activeJoints.size > 4) result.moreThanFourInfluenceVertices++
  }
  return result
}
export function summarizeSkinWeights(source: SkinWeightAudit['source'], meshes: SkinWeightMeshAudit[], error?: string, armatures?: SkinArmatureAudit[]): SkinWeightAudit {
  const vertexCount = meshes.reduce((sum, m) => sum + m.vertexCount, 0)
  const invalidVertices = meshes.reduce((sum, m) => sum + m.invalidVertices, 0)
  return {
    version: skinWeightAuditVersion,
    status: error ? 'unavailable' : meshes.length && vertexCount ? 'ready' : meshes.length ? 'unavailable' : 'not_applicable',
    source, meshes, ...(armatures ? { armatures } : {}), vertexCount, invalidVertices,
    numericalValidity: !error && vertexCount ? (vertexCount - invalidVertices) / vertexCount : null,
    limitations: [
      '仅检查源权重数值、骨骼索引与绑定数据，不调用视觉AI，不自动修改或归一化源模型。',
      '数值有效不代表骨骼语义正确或动作变形自然；硬绑定、左右串权重、关节塌陷不能仅靠数值有效率保证检出。',
      '超过4个有效影响骨骼不直接视为坏权重；单独记录当前查看器可能裁减影响数的兼容性风险。',
      '无骨骼蒙皮的静态网格、刚性节点动画和纯形变动画不适用，不视为坏权重。',
    ],
    ...(error ? { error } : meshes.length && !vertexCount ? { error: '蒙皮存在，但没有可检查顶点' } : {}),
  }
}
export type SkinQualityAssessment = {
  status: 'evaluated' | 'not_applicable' | 'unavailable' | 'not_configured'
  quality: 'good' | 'bad' | null
  score: number | null
  threshold: number | null
  metric: 'numerical_validity'
}
/** Caller must supply an agreed threshold; intentionally no guessed default. */
export function assessSkinQuality(audit: SkinWeightAudit, minimum?: number): SkinQualityAssessment {
  if (minimum !== undefined && (!Number.isFinite(minimum) || minimum < 0 || minimum > 1)) throw Error('蒙皮阈值必须在0到1之间')
  const validScore = typeof audit.numericalValidity === 'number' && Number.isFinite(audit.numericalValidity) && audit.numericalValidity >= 0 && audit.numericalValidity <= 1
  const validCounters = audit.version === skinWeightAuditVersion && Number.isSafeInteger(audit.vertexCount) && audit.vertexCount > 0 && Number.isSafeInteger(audit.invalidVertices) && audit.invalidVertices >= 0 && audit.invalidVertices <= audit.vertexCount
    && validScore && Math.abs(audit.numericalValidity! - (audit.vertexCount-audit.invalidVertices)/audit.vertexCount) < 1e-10
  const status = audit.status === 'not_applicable' ? 'not_applicable' : audit.status !== 'ready' || !validCounters ? 'unavailable' : minimum === undefined ? 'not_configured' : 'evaluated'
  return { status, quality: status === 'evaluated' ? audit.numericalValidity! >= minimum! ? 'good' : 'bad' : null,
    score: validScore ? audit.numericalValidity : null, threshold: minimum ?? null, metric: 'numerical_validity' }
}
/** Apply exactly once, to the original visual classification, never to an already-downgraded value. */
export function applySkinDowngrade(base: 'PASS' | 'REVIEW' | 'REJECT', skin: Pick<SkinQualityAssessment, 'status' | 'quality' | 'score' | 'threshold'> & { metric: string }) {
  const final = skin.status === 'evaluated' && skin.quality === 'bad'
    ? base === 'PASS' ? 'REVIEW' : 'REJECT' : base
  return { baseDecision: base, decision: final as 'PASS' | 'REVIEW' | 'REJECT', downgraded: final !== base, skin }
}
