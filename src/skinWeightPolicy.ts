import { assessSkinQuality, applySkinDowngrade, summarizeSkinWeights, type SkinWeightAudit } from './skinWeightAudit.ts'

export type SkinWeightPolicy = { metric: 'numerical_validity'; minimum: number; confirmed: true }
// The earlier quality metric/threshold has not been recovered. Do not invent a production cutoff.
// This diagnostic is numerical validity, not a validated proxy for natural deformation.
export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = undefined
export function skinDecisionFor(base: 'PASS' | 'REVIEW' | 'REJECT', audit?: SkinWeightAudit, policy = activeSkinWeightPolicy) {
  if (policy && (policy.metric !== 'numerical_validity' || policy.confirmed !== true)) throw Error('蒙皮判定必须使用已确认的指标与阈值')
  const source = audit ?? summarizeSkinWeights('unknown', [], '该记录没有源蒙皮检查数据')
  const quality = assessSkinQuality(source, policy?.confirmed === true ? policy.minimum : undefined)
  return applySkinDowngrade(base, quality)
}
export function skinDowngradeReason(base: 'PASS' | 'REVIEW' | 'REJECT', audit?: SkinWeightAudit) {
  const result = skinDecisionFor(base, audit)
  if (!result.downgraded) return ''
  return `现有外观结论为${base === 'PASS' ? '通过' : '人工审核'}，蒙皮检查不合格，仅降一级至${result.decision === 'REVIEW' ? '人工审核' : '拒绝'}。`
}
