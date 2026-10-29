/** Local resource facts, independent of AI image judgements. */
export const materialAuditVersion = '2026-10-21-material-resources-v1'
export type MaterialResourceAudit = {
  version: string
  format: 'glb' | 'gltf' | 'fbx' | 'unknown'
  status: 'ready' | 'unavailable'
  surfaceCount: number
  materialCount: number
  imageCount: number
  declaredTextureCount: number
  colorTextureCount: number
  auxiliaryTextureCount: number
  brokenAuxiliaryTextures: number
  unboundTextureCount: number
  texturedSurfaces: number
  explicitColorSurfaces: number
  vertexColorSurfaces: number
  uncoloredSurfaces: number
  undefinedColorSurfaces: number
  brokenColorSurfaces: number
  missingUvSurfaces: number
  unresolvedReferences: number
  issues: string[]
}
export type ResourceReader = (uri: string) => Uint8Array | undefined
export function emptyMaterialAudit(format: MaterialResourceAudit['format'] = 'unknown'): MaterialResourceAudit {
  return { version: materialAuditVersion, format, status: 'ready', surfaceCount: 0, materialCount: 0, imageCount: 0, declaredTextureCount: 0, colorTextureCount: 0, auxiliaryTextureCount: 0, brokenAuxiliaryTextures: 0, unboundTextureCount: 0, texturedSurfaces: 0, explicitColorSurfaces: 0, vertexColorSurfaces: 0, uncoloredSurfaces: 0, undefinedColorSurfaces: 0, brokenColorSurfaces: 0, missingUvSurfaces: 0, unresolvedReferences: 0, issues: [] }
}
const text = new TextDecoder()
const validColor = (v: unknown) => Array.isArray(v) && v.length >= 3 && v.slice(0,3).every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0)
function dataUri(uri: string) {
  const m = /^data:[^,]*;base64,([A-Za-z0-9+/=\s]+)$/.exec(uri)
  if (!m) return undefined
  try { return Uint8Array.from(atob(m[1].replace(/\s/g,'')), c=>c.charCodeAt(0)) } catch { return undefined }
}
export function hasImagePayload(bytes?: Uint8Array) {
  if (!bytes || bytes.length < 16) return false
  const head = text.decode(bytes.subarray(0,12))
  return bytes[0]===0x89&&head.slice(1,4)==='PNG'&&bytes.length>=24
    || bytes[0]===0xff&&bytes[1]===0xd8&&bytes.length>=16
    || head.startsWith('RIFF')&&head.endsWith('WEBP')
    || head.startsWith('GIF8') || head.startsWith('BM')
    || bytes[0]===0xab&&head.includes('KTX')
}
function imageReference(uri: unknown, read?: ResourceReader): 'available' | 'missing' | 'unknown' {
  if(typeof uri!=='string'||!uri)return 'missing'
  if(uri.startsWith('data:'))return hasImagePayload(dataUri(uri))?'available':'missing'
  if(!read)return 'unknown'
  return hasImagePayload(read(uri))?'available':'missing'
}

// glTF JSON is untrusted asset data; never execute extensions or fetch remote URIs.
export function auditGltfResources(json: any, binary?: Uint8Array, read?: ResourceReader): MaterialResourceAudit {
  const out=emptyMaterialAudit(binary?'glb':'gltf')
  out.materialCount=Array.isArray(json.materials)?json.materials.length:0
  out.imageCount=Array.isArray(json.images)?json.images.length:0
  out.declaredTextureCount=Array.isArray(json.textures)?json.textures.length:0
  const colorTextures=new Set<number>(), auxiliaryTextures=new Set<number>(), boundTextures=new Set<number>()
  const imageState=(textureIndex:number) => {
    const texture=json.textures?.[textureIndex]
    const source=texture?.source??texture?.extensions?.KHR_texture_basisu?.source??texture?.extensions?.EXT_texture_webp?.source
    const image=json.images?.[source]
    if(!image)return 'missing'
    if(image.uri)return imageReference(image.uri,read)
    const view=json.bufferViews?.[image.bufferView]
    if(!view||!Number.isSafeInteger(view.byteLength)||view.byteLength<=0)return 'missing'
    const buffer=view.buffer===0&&binary?binary:typeof json.buffers?.[view.buffer]?.uri==='string'?(json.buffers[view.buffer].uri.startsWith('data:')?dataUri(json.buffers[view.buffer].uri):read?.(json.buffers[view.buffer].uri)):undefined
    if(!buffer)return read?'missing':'unknown'
    const offset=view.byteOffset??0
    if(!Number.isSafeInteger(offset)||offset<0||offset+view.byteLength>buffer.length)return 'missing'
    return hasImagePayload(buffer.subarray(offset,offset+view.byteLength))?'available':'missing'
  }
  const reachableMeshes=new Set<number>()
  if(Array.isArray(json.nodes)&&Array.isArray(json.scenes)&&json.scenes.length){
    const visited=new Set<number>(),queue=[...(json.scenes[json.scene??0]?.nodes??[])]
    while(queue.length){const id=queue.pop();if(visited.has(id))continue;visited.add(id);const n=json.nodes[id];if(!n)continue;if(Number.isInteger(n.mesh))reachableMeshes.add(n.mesh);queue.push(...(n.children??[]))}
  }else for(let i=0;i<(json.meshes?.length??0);i++)reachableMeshes.add(i)
  for(const meshId of reachableMeshes)for(const primitive of json.meshes?.[meshId]?.primitives??[]){
    out.surfaceCount++
    const m=json.materials?.[primitive.material],pbr=m?.pbrMetallicRoughness,spec=m?.extensions?.KHR_materials_pbrSpecularGlossiness
    const base=pbr?.baseColorTexture??spec?.diffuseTexture
    const hasVertex=Number.isInteger(primitive.attributes?.COLOR_0)&&(json.accessors?.[primitive.attributes.COLOR_0]?.count??0)>0
    const explicit=validColor(pbr?.baseColorFactor??spec?.diffuseFactor)
    if(hasVertex)out.vertexColorSurfaces++
    if(explicit)out.explicitColorSurfaces++
    for(const t of [m?.normalTexture,m?.occlusionTexture,m?.emissiveTexture,pbr?.metallicRoughnessTexture,spec?.specularGlossinessTexture])if(Number.isInteger(t?.index)){auxiliaryTextures.add(t.index);boundTextures.add(t.index)}
    if(Number.isInteger(base?.index)){
      colorTextures.add(base.index);boundTextures.add(base.index)
      const uv=base.extensions?.KHR_texture_transform?.texCoord??base.texCoord??0
      const accessor=primitive.attributes?.['TEXCOORD_'+uv]
      if(!Number.isInteger(accessor)||(json.accessors?.[accessor]?.count??0)===0)out.missingUvSurfaces++
      const state=imageState(base.index)
      if(state==='available')out.texturedSurfaces++
      else if(state==='missing')out.brokenColorSurfaces++
      else out.unresolvedReferences++
    }else if(!hasVertex&&!explicit){if(m)out.undefinedColorSurfaces++;else out.uncoloredSurfaces++}
  }
  for(const index of auxiliaryTextures){const state=imageState(index);if(state==='missing')out.brokenAuxiliaryTextures++;else if(state==='unknown')out.unresolvedReferences++}
  out.colorTextureCount=colorTextures.size;out.auxiliaryTextureCount=auxiliaryTextures.size;out.unboundTextureCount=Math.max(0,out.declaredTextureCount-boundTextures.size)
  return out
}

type FbxProperty = number | string | boolean | Uint8Array | { arrayLength: number }
type FbxNode = { name: string; props: FbxProperty[]; children: FbxNode[] }
/** Reads metadata only. Large vertex/index arrays are skipped without inflation. */
function fbxMetadata(bytes: Uint8Array) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),version=view.getUint32(23,true),wide=version>=7500,header=wide?25:13
  const u64=(offset:number)=>{const n=Number(view.getBigUint64(offset,true));if(!Number.isSafeInteger(n))throw Error('FBX索引超限');return n}
  let nodes=0
  const parse=(offset:number,parent:string,depth=0):{node?:FbxNode;next:number;terminal?:boolean}=>{
    if(depth>32||++nodes>100000)throw Error('FBX元数据超出预算')
    if(offset+header>bytes.length)return {next:bytes.length}
    const end=wide?u64(offset):view.getUint32(offset,true)
    if(!end)return {next:offset+header,terminal:true}
    if(end>bytes.length||end<=offset)throw Error('FBX节点边界无效')
    const count=wide?u64(offset+8):view.getUint32(offset+4,true),propLen=wide?u64(offset+16):view.getUint32(offset+8,true)
    const nameLen=bytes[offset+header-1],name=text.decode(bytes.subarray(offset+header,offset+header+nameLen))
    const keep=parent===''?['Objects','Connections'].includes(name):parent==='Objects'?['Material','Texture','Video','Geometry','Model'].includes(name):parent==='Connections'?name==='C':parent==='Geometry'?['LayerElementUV','LayerElementColor','LayerElementMaterial'].includes(name):true
    if(!keep)return {next:end}
    let p=offset+header+nameLen
    if(count>100000||p+propLen>end)throw Error('FBX属性边界无效')
    const props:FbxProperty[]=[]
    for(let i=0;i<count;i++){
      const type=String.fromCharCode(bytes[p++]);let value:FbxProperty
      switch(type){
        case 'Y':value=view.getInt16(p,true);p+=2;break
        case 'C':value=Boolean(bytes[p++]);break
        case 'I':value=view.getInt32(p,true);p+=4;break
        case 'F':value=view.getFloat32(p,true);p+=4;break
        case 'D':value=view.getFloat64(p,true);p+=8;break
        case 'L':value=Number(view.getBigInt64(p,true));p+=8;if(!Number.isSafeInteger(value))throw Error('FBX对象ID超限');break
        case 'S':case 'R':{const length=view.getUint32(p,true);p+=4;if(p+length>end)throw Error('FBX内容长度无效');value=type==='S'?text.decode(bytes.subarray(p,p+length)):bytes.subarray(p,p+length);p+=length;break}
        case 'f':case 'd':case 'l':case 'i':case 'b':case 'c':{const length=view.getUint32(p,true),stored=view.getUint32(p+8,true);p+=12+stored;value={arrayLength:length};break}
        default:throw Error('未支持的FBX属性类型')
      }
      if(p>end)throw Error('FBX属性溢出')
      props.push(value)
    }
    p=offset+header+nameLen+propLen
    const children:FbxNode[]=[]
    while(p+header<=end){const child=parse(p,name,depth+1);if(child.next<=p)throw Error('FBX节点未前进');p=child.next;if(child.node)children.push(child.node);if(child.terminal)break}
    return {node:{name,props,children},next:end}
  }
  const roots:FbxNode[]=[];let offset=27
  while(offset+header<bytes.length){const r=parse(offset,'');if(!r.node&&r.next<=offset+header)break;if(r.node)roots.push(r.node);offset=r.next}
  return roots
}
function auditFbxResources(bytes: Uint8Array,read?:ResourceReader) {
  const roots=fbxMetadata(bytes),objects=roots.find(n=>n.name==='Objects')?.children??[],connections=roots.find(n=>n.name==='Connections')?.children??[]
  const out=emptyMaterialAudit('fbx')
  const typed=(name:string)=>objects.filter(n=>n.name===name)
  const byId=new Map(objects.map(n=>[n.props[0],n]))
  const child=(n:FbxNode,name:string)=>n.children.find(c=>c.name===name)
  const links=connections.filter(n=>n.name==='C').map(n=>({from:n.props[1],to:n.props[2],kind:String(n.props[0]),slot:String(n.props[3]??'')}))
  out.materialCount=typed('Material').length;out.declaredTextureCount=typed('Texture').length;out.imageCount=typed('Video').length
  const colorTextures=new Set<unknown>(),aux=new Set<unknown>(),bound=new Set<unknown>()
  const textureState=(id:FbxProperty)=>{
    const texture=byId.get(id),videoLink=links.find(l=>l.to===id&&byId.get(l.from)?.name==='Video'),video=videoLink?byId.get(videoLink.from):undefined
    if(!texture)return 'missing'
    const content=video?child(video,'Content')?.props[0]:undefined
    const embedded=content instanceof Uint8Array?content:typeof content==='string'&&content.startsWith('data:')?dataUri(content):undefined
    const filename=video?(child(video,'RelativeFilename')??child(video,'Filename'))?.props[0]:undefined
    const uri=filename??(child(texture,'RelativeFilename')??child(texture,'FileName'))?.props[0]
    return embedded?.length?hasImagePayload(embedded)?'available':'missing':imageReference(uri,read)
  }
  const hasLayer=(g:FbxNode,name:string,dataName:string)=>g.children.some(n=>n.name===name&&n.children.some(c=>c.name===dataName&&typeof c.props[0]==='object'&&c.props[0]!==null&&'arrayLength'in c.props[0]&&c.props[0].arrayLength>0))
  for(const model of typed('Model').filter(n=>n.props[2]==='Mesh')){
    const geometries=links.filter(l=>l.to===model.props[0]).map(l=>byId.get(l.from)).filter((n):n is FbxNode=>n?.name==='Geometry')
    for(const g of geometries){
      const materials=links.filter(l=>l.to===model.props[0]).map(l=>byId.get(l.from)).filter((n):n is FbxNode=>n?.name==='Material')
      const vertex=hasLayer(g,'LayerElementColor','Colors'),uv=hasLayer(g,'LayerElementUV','UV')
      for(const material of materials.length?materials:[undefined]){
        out.surfaceCount++;if(vertex)out.vertexColorSurfaces++
        const properties=material?child(material,'Properties70')?.children??[]:[]
        const diffuse=properties.find(n=>n.name==='P'&&['DiffuseColor','Diffuse'].includes(String(n.props[0])))
        const explicit=!!diffuse&&validColor(diffuse.props.slice(-3))
        if(explicit)out.explicitColorSurfaces++
        const textures=material?links.filter(l=>l.to===material.props[0]&&byId.get(l.from)?.name==='Texture'):[]
        const base=textures.find(l=>/^(DiffuseColor|Maya\|baseColor|BaseColor)$/i.test(l.slot))
        for(const t of textures){bound.add(t.from);if(t===base)colorTextures.add(t.from);else aux.add(t.from)}
        if(base){
          if(!uv)out.missingUvSurfaces++
          const state=textureState(base.from)
          if(state==='available')out.texturedSurfaces++
          else if(state==='missing')out.brokenColorSurfaces++
          else out.unresolvedReferences++
        }else if(!vertex&&!explicit){if(material)out.undefinedColorSurfaces++;else out.uncoloredSurfaces++}
      }
    }
  }
  for(const id of aux){const state=textureState(id as FbxProperty);if(state==='missing')out.brokenAuxiliaryTextures++;else if(state==='unknown')out.unresolvedReferences++}
  out.colorTextureCount=colorTextures.size;out.auxiliaryTextureCount=aux.size;out.unboundTextureCount=Math.max(0,out.declaredTextureCount-bound.size)
  return out
}
export function auditMaterialBytes(bytes:Uint8Array,read?:ResourceReader):MaterialResourceAudit {
  try{
    const header=text.decode(bytes.subarray(0,24))
    if(header.startsWith('Kaydara FBX Binary'))return auditFbxResources(bytes,read)
    if(header.startsWith('glTF')){
      const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
      if(v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.length)throw Error('GLB文件头无效')
      let offset=12,json:any,binary:Uint8Array|undefined
      while(offset+8<=bytes.length){const length=v.getUint32(offset,true),type=v.getUint32(offset+4,true);offset+=8;if(offset+length>bytes.length)throw Error('GLB分块越界');if(type===0x4e4f534a)json=JSON.parse(text.decode(bytes.subarray(offset,offset+length)).trim());else if(type===0x004e4942)binary=bytes.subarray(offset,offset+length);offset+=length}
      if(!json)throw Error('GLB没有JSON定义');return {...auditGltfResources(json,binary,read),format:'glb'}
    }
    if(header.trimStart().startsWith('{'))return auditGltfResources(JSON.parse(text.decode(bytes)),undefined,read)
    return {...emptyMaterialAudit(),status:'unavailable',issues:['当前资源格式未支持本地材质审计，不能把默认渲染材质当成源文件材质。']}
  }catch(error){return {...emptyMaterialAudit(),status:'unavailable',issues:[error instanceof Error?error.message:'材质数据读取失败']}}
}

export type MaterialAdmission = { action: 'allow'|'review'|'reject'; code:string; reason:string }
export function materialAdmission(a?:MaterialResourceAudit,legacyTextureCount?:number|null):MaterialAdmission {
  if(!a){return legacyTextureCount===0?{action:'review',code:'material_source_unverified',reason:'已记录无贴图，但尚无源文件中的明确纯色材质或顶点色证明；不能仅按默认白模放行。'}:{action:'allow',code:'legacy_texture_record',reason:'沿用历史贴图记录，源文件资源审计尚未提供。'}}
  if(a.status!=='ready'||a.surfaceCount===0)return {action:'review',code:'material_audit_unavailable',reason:'本地材质资源未能读取，不能确认有效的材质表达。'}
  if(a.brokenColorSurfaces>0||a.missingUvSurfaces>0)return {action:'reject',code:'broken_color_resource',reason:`颜色贴图绑定异常：${a.brokenColorSurfaces} 处图片内容缺失/无效，${a.missingUvSurfaces} 处缺少对应UV；这是本地确认的资源异常。`}
  if(a.uncoloredSurfaces===a.surfaceCount)return {action:'reject',code:'bare_default_surface',reason:'模型表面没有绑定颜色贴图、没有源文件材质定义，也没有顶点色，仅依赖默认白模显示，未达到材质展示要求。'}
  if(a.unresolvedReferences>0||a.uncoloredSurfaces>0||a.undefinedColorSurfaces>0||a.brokenAuxiliaryTextures>0)return {action:'review',code:'incomplete_material_binding',reason:'部分表面缺少明确颜色表达，或存在未核实/失效的辅助贴图引用；法线、粗糙度等辅助贴图不等同于颜色贴图。'}
  return {action:'allow',code:'material_resources_present',reason:`已核实颜色贴图 ${a.colorTextureCount} 个、辅助贴图 ${a.auxiliaryTextureCount} 个；显式纯色材质表面 ${a.explicitColorSurfaces} 处、顶点色表面 ${a.vertexColorSurfaces} 处。资源存在不代替外观质量判断。`}
}
