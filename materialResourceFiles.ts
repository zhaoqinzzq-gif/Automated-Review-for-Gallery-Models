import fs from 'node:fs'
import path from 'node:path'
import {auditMaterialBytes, type MaterialResourceAudit} from './src/materialResourceAudit.ts'

const cache = new Map<string,{stamp:string;audit:MaterialResourceAudit}>()
/** Local file data only. Never follows network URLs or external absolute paths. */
export function inspectMaterialFile(file:string,allowedRoot=path.dirname(file)):MaterialResourceAudit {
  const stat=fs.statSync(file),stamp=stat.size+':'+stat.mtimeMs,root=fs.realpathSync(allowedRoot)
  const cached=cache.get(file)
  if(cached?.stamp===stamp&&cached.audit.unresolvedReferences===0&&cached.audit.brokenColorSurfaces===0&&cached.audit.brokenAuxiliaryTextures===0)return cached.audit
  let hasExternal=false
  const audit=auditMaterialBytes(fs.readFileSync(file),uri=>{
    hasExternal=true
    if(/^[a-z][a-z\d+.-]*:/i.test(uri)||uri.startsWith('//'))return undefined
    try{
      const decoded=decodeURIComponent(uri).replaceAll('\\',path.sep),target=path.resolve(path.dirname(file),decoded)
      if(target!==root&&!target.startsWith(root+path.sep))return undefined
      const real=fs.realpathSync(target);if(real!==root&&!real.startsWith(root+path.sep))return undefined
      const s=fs.statSync(real);if(!s.isFile()||s.size>64*1024*1024)return undefined
      return fs.readFileSync(real)
    }catch{return undefined}
  })
  // External textures can change without the model changing; do not cache them.
  if(!hasExternal)cache.set(file,{stamp,audit})
  if(cache.size>2048)cache.delete(cache.keys().next().value!)
  return audit
}
