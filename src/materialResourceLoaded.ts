import { Mesh } from 'three'
import type { Object3D, Texture } from 'three'
import {emptyMaterialAudit, type MaterialResourceAudit} from './materialResourceAudit.ts'

function loadedImage(texture: Texture) {
  const image=texture.image as {width?:number;height?:number;data?:unknown;naturalWidth?:number}|undefined
  return Boolean(image && (image.width??image.naturalWidth??0)>0 && (image.height??0)>0)
    || Boolean('isCompressedTexture'in texture && texture.isCompressedTexture && texture.mipmaps?.length)
}
/** Refine file declarations with real loader results, before display materials are created. */
export function auditLoadedMaterialResources(model:Object3D,source?:MaterialResourceAudit) {
  const audit:MaterialResourceAudit=source?{...source,issues:[...source.issues]}:{...emptyMaterialAudit(),status:'unavailable',issues:['没有源文件材质定义，不能把渲染器默认材质作为设计证明。']}
  const allTextures=new Set<Texture>(),colorTextures=new Set<Texture>()
  let failedColorSlots=0,loadedColorSlots=0
  const failedAuxiliary=new Set<Texture>()
  model.traverse(o=>{
    if(!(o instanceof Mesh))return
    for(const material of Array.isArray(o.material)?o.material:[o.material]){
      for(const [slot,value]of Object.entries(material)){
        if(!value||typeof value!=='object'||!('isTexture'in value)||value.isTexture!==true)continue
        const texture=value as Texture
        allTextures.add(texture)
        if(slot==='map'){colorTextures.add(texture);if(loadedImage(texture))loadedColorSlots++;else failedColorSlots++}
        else if(!loadedImage(texture))failedAuxiliary.add(texture)
      }
    }
  })
  audit.brokenAuxiliaryTextures=Math.max(audit.brokenAuxiliaryTextures,failedAuxiliary.size)
  if(source?.colorTextureCount){
    if(failedColorSlots || colorTextures.size < source.colorTextureCount){audit.brokenColorSurfaces=Math.max(audit.brokenColorSurfaces,failedColorSlots||1);audit.issues.push('源文件声明颜色贴图，但至少一处未成功加载或未绑定到显示材质。')}
    if(!failedColorSlots&&!failedAuxiliary.size&&colorTextures.size>=source.colorTextureCount&&allTextures.size>=source.colorTextureCount+source.auxiliaryTextureCount&&audit.unresolvedReferences>0){audit.texturedSurfaces=Math.max(audit.texturedSurfaces,loadedColorSlots);audit.unresolvedReferences=0}
  }
  return {audit,textureCount:[...allTextures].filter(loadedImage).length,loadedColorSlots}
}
