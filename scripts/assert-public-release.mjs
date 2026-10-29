import fs from 'node:fs/promises'
import path from 'node:path'
const root=path.resolve(process.argv[2]||'dist')
const hits=[]
const privatePath=/(^|[/])(local-only|local-control)([/]|$)|localControlPlugin|timing-events|timing-pending|control-private|(^|[/])model-storage\.json($|[.])/i
const privateText=new RegExp(['__local'+'-control','本地'+'总控','local-control'+'-timing-v1','timing-events'+String.raw`\.jsonl`,'local-only'+'/browser'].join('|'))
async function walk(directory){
 for(const entry of await fs.readdir(directory,{withFileTypes:true})){
  const full=path.join(directory,entry.name),relative=path.relative(root,full).replaceAll("\\","/")
  if(privatePath.test(relative)){hits.push(relative);continue}
  if(entry.isDirectory()){await walk(full);continue}
  if(entry.isSymbolicLink()){hits.push(relative+' (symlink is not allowed in a public stage)');continue}
  if(/\.(html|js|mjs|css|json|map)$/i.test(entry.name)&&privateText.test(await fs.readFile(full,'utf8')))hits.push(relative+' (private content)')
 }
}
await walk(root)
if(hits.length){console.error('PRIVATE RELEASE BLOCKED:\n'+hits.join('\n'));process.exitCode=1}
else console.log('PASS public release contains no local control page, route, timing adapter or history: '+root)
