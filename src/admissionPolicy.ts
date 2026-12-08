export const minimumPassAppeal = 0.90
/** Strict floor on the valid, unrounded final score; not a new scoring formula. */
export const minimumReviewAppeal = 0.70
export type AppealAdmission = { score:number|null; threshold:number; rejectThreshold:number; rejected:boolean; eligible:boolean; reason:string }
export function appealAdmission(value:unknown):AppealAdmission {
  const valid=typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1
  const score=valid?value:null
  const rejected=valid&&value<minimumReviewAppeal
  return {score,threshold:minimumPassAppeal,rejectThreshold:minimumReviewAppeal,rejected,eligible:valid&&value>=minimumPassAppeal,reason:!valid?'展示吸引力分数无效，不能进入通过。':rejected?`最终展示吸引力 ${value} < ${minimumReviewAppeal}，低于最低准入线，直接拒绝。`:value<minimumPassAppeal?`展示吸引力 ${value} < ${minimumPassAppeal}，未达到通过门槛，不能进入通过类别。`:`展示吸引力 ${value} ≥ ${minimumPassAppeal}，达到通过门槛。`}
}
