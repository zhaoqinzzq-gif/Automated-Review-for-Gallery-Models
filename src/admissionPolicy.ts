export const minimumPassAppeal = 0.90
export type AppealAdmission = { score:number|null; threshold:number; eligible:boolean; reason:string }
export function appealAdmission(value:unknown):AppealAdmission {
  const valid=typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1
  const score=valid?value:null
  return {score,threshold:minimumPassAppeal,eligible:valid&&value>=minimumPassAppeal,reason:!valid?'展示吸引力分数无效，不能进入通过。':value<minimumPassAppeal?`展示吸引力 ${value} < ${minimumPassAppeal}，未达到通过门槛，不能进入通过类别。`:`展示吸引力 ${value} ≥ ${minimumPassAppeal}，达到通过门槛。`}
}
