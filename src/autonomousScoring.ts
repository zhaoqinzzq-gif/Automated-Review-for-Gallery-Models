import { decideEligibility, gateForDecision, type GalleryEvaluation } from './galleryEvaluation.ts'

export type AutonomousScores = { retentionProbability: number; appealScore: number; decisionConfidence: number }
export const autonomousScoreProperties = Object.fromEntries(['retentionProbability', 'appealScore', 'decisionConfidence'].map((key) => [key, { type: 'number', minimum: 0, maximum: 1 }]))

export function readAutonomousScores(value: unknown): AutonomousScores {
  const raw = value as Record<string, unknown>
  for (const key of Object.keys(autonomousScoreProperties)) if (typeof raw?.[key] !== 'number' || !Number.isFinite(raw[key]) || (raw[key] as number) < 0 || (raw[key] as number) > 1) throw new Error('汇总评分缺少有效的保留概率、吸引力或判断置信度')
  return { retentionProbability: raw.retentionProbability as number, appealScore: raw.appealScore as number, decisionConfidence: raw.decisionConfidence as number }
}

export function applyAutonomousScores(evaluation: GalleryEvaluation, scores: AutonomousScores): GalleryEvaluation {
  const integrityGates = Object.fromEntries(Object.entries(evaluation.integrityGates).map(([key, gate]) => [key, { ...gate, confidence: scores.decisionConfidence }])) as GalleryEvaluation['integrityGates']
  const decision = decideEligibility({ meshOk: evaluation.eligibilityDecision !== 'INVALID', integrityGates, retentionProbability: scores.retentionProbability, decisionConfidence: scores.decisionConfidence })
  const retentionProbability = decision === 'INVALID' ? 0 : decision === 'REJECT' ? Math.min(scores.retentionProbability, .29) : decision === 'REVIEW' ? Math.min(scores.retentionProbability, .69) : scores.retentionProbability
  return { ...evaluation, integrityGates, retentionProbability, score: retentionProbability, appealScore: scores.appealScore, decisionConfidence: scores.decisionConfidence, eligibilityDecision: decision, gate: gateForDecision(decision, retentionProbability), grade: decision === 'REJECT' || decision === 'INVALID' ? 'Fail' : decision === 'REVIEW' ? 'C' : retentionProbability >= .87 ? 'S' : retentionProbability >= .8 ? 'A' : 'B' }
}


/** Formula-based review needs the old five dimensions and findings, but no AI appeal estimate. */
export const observationScoreProperties = Object.fromEntries(['retentionProbability','decisionConfidence'].map(key=>[key,{type:'number',minimum:0,maximum:1}]))
export function readObservationScores(value: unknown): Pick<AutonomousScores,'retentionProbability'|'decisionConfidence'> {
  const raw=value as Record<string,unknown>
  for(const key of Object.keys(observationScoreProperties)) if(typeof raw?.[key]!=='number'||!Number.isFinite(raw[key])||(raw[key] as number)<0||(raw[key] as number)>1)throw Error('缺少有效的保留概率或判断置信度')
  return {retentionProbability:raw.retentionProbability as number,decisionConfidence:raw.decisionConfidence as number}
}
