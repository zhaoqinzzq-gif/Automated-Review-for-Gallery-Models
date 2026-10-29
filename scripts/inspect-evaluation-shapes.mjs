import fs from 'node:fs'
import path from 'node:path'
const dirs=fs.readdirSync('data/evaluation-history')
for(const d of dirs.slice(0,5)){
 const files=fs.readdirSync('data/evaluation-history/'+d).filter(f=>f.endsWith('.json'))
 console.log('dir',d,'files',files.length)
 for(const f of files.slice(0,2)){
  const p='data/evaluation-history/'+d+'/'+f; const st=fs.statSync(p); const r=JSON.parse(fs.readFileSync(p,'utf8'));
  console.log(' file',f,'size',st.size,'keys',Object.keys(r));
  console.log(' eval keys',Object.keys(r.evaluation||{}));
  console.log(' screenshots? ',JSON.stringify({local:r.evaluation?.localReview?.targets?.map(t=>({id:t.id, screenshot: t.screenshot && Object.keys(t.screenshot), alt:t.alternateScreenshot&&Object.keys(t.alternateScreenshot), feats:t.features?.length})), issues:r.evaluation?.issues?.map(i=>({ss:i.screenshot&&Object.keys(i.screenshot)}))}).slice(0,1000));
 }
}
const p='data/ai-evaluations.json'; const r=JSON.parse(fs.readFileSync(p,'utf8')); const first=Object.values(r)[0]; console.log('main first screenshot keys',JSON.stringify({local:first.evaluation?.localReview?.targets?.map(t=>({id:t.id,s:t.screenshot&&Object.keys(t.screenshot),alt:t.alternateScreenshot&&Object.keys(t.alternateScreenshot)})),issues:first.evaluation?.issues?.map(i=>i.screenshot&&Object.keys(i.screenshot))}).slice(0,3000));
