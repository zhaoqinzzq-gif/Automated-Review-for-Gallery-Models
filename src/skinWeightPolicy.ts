import { assessSkinHealth } from './skinHealthScore.ts'
import { assessSkinQuality, applySkinDowngrade, summarizeSkinWeights, type SkinWeightAudit } from './skinWeightAudit.ts'

export type SkinWeightPolicy = { metric: 'numerical_validity'; minimum: number; confirmed: true } | { metric: 'skin_health_100'; minimum: 95; confirmed: true }
// Enabled locally by owner request on 2026-10-29; previously exported demo packages remain unchanged.
export const activeSkinWeightPolicy: SkinWeightPolicy | undefined = { metric: 'skin_health_100', minimum: 95, confirmed: true }
export function skinDecisionFor(base: 'PASS' | 'REVIEW' | 'REJECT', audit?: SkinWeightAudit, policy = activeSkinWeightPolicy) {
  if (policy && (!['numerical_validity', 'skin_health_100'].includes(policy.metric) || policy.confirmed !== true)) throw Error('蒙皮判定必须使用已确认的指标与阈值')
  const source = audit ?? summarizeSkinWeights('unknown', [], '该记录没有源蒙皮检查数据')
  if (policy?.metric === 'skin_health_100' && policy.minimum !== 95) throw Error('四项扣分规则门槛必须为95分')
  const quality = policy?.metric === 'skin_health_100' ? assessSkinHealth(source) : assessSkinQuality(source, policy?.confirmed === true ? policy.minimum : undefined)
  return applySkinDowngrade(base, quality)
}
export function skinDowngradeReason(base: 'PASS' | 'REVIEW' | 'REJECT', audit?: SkinWeightAudit) {
  const result = skinDecisionFor(base, audit)
  if (!result.downgraded) return ''
  return `现有外观结论为${base === 'PASS' ? '通过' : '人工审核'}，蒙皮检查不合格，仅降一级至${result.decision === 'REVIEW' ? '人工审核' : '拒绝'}。`
}
