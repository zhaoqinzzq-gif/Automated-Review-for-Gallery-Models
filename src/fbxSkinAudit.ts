import { buildArmatureAudits } from './skinHealthScore.ts'
import { Matrix4 } from 'three'
import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js'
import { auditWeightMesh, summarizeSkinWeights, type SkinWeightAudit, type SkinWeightMeshAudit, type WeightInfluence } from './skinWeightAudit.ts'
type Value = number | string | number[] | { length: number }
type Node = { name: string; properties: Value[]; children: Node[] }
const decoder = new TextDecoder()
const maxArrayValues = 30_000_000
/** Source FBX clusters, before the render loader drops extra influences or normalizes weights. */
export function auditFbxSkinWeights(bytes: Uint8Array): SkinWeightAudit {
  const meshes: SkinWeightMeshAudit[] = []
  try {
    if (!decoder.decode(bytes.subarray(0,23)).startsWith('Kaydara FBX Binary')) return summarizeSkinWeights('fbx_cluster', [], 'ASCII FBX 可预览，但源Cluster权重检查暂不支持；不判好或坏')
    if (bytes.length < 27) throw Error('FBX文件头不完整')
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const wide = data.getUint32(23,true) >= 7500, header = wide ? 25 : 13
    let nodeCount = 0, arrayBytes = 0
    const uint = (offset: number) => {
      const value = wide ? Number(data.getBigUint64(offset,true)) : data.getUint32(offset,true)
      if (!Number.isSafeInteger(value)) throw Error('FBX索引超限')
      return value
    }
    const readNode = (offset: number, parent: string, depth = 0): { next: number; node?: Node; terminal?: boolean } => {
      if (++nodeCount > 100000 || depth > 32 || offset + header > bytes.length) throw Error('FBX节点超出检查预算或被截断')
      const end = uint(offset)
      if (!end) return { next: offset + header, terminal: true }
      const count = uint(offset + (wide ? 8 : 4)), length = uint(offset + (wide ? 16 : 8))
      const nameLength = bytes[offset+header-1], start = offset+header+nameLength
      if (end > bytes.length || end <= offset || start+length > end || count > 100000) throw Error('FBX属性或节点边界无效')
      const name = decoder.decode(bytes.subarray(offset+header,start))
      const keep = parent === '' ? ['Objects','Connections'].includes(name)
        : parent === 'Objects' ? ['Geometry','Deformer','Model'].includes(name)
        : parent === 'Connections' ? name === 'C'
        : parent === 'Geometry' ? name === 'Vertices'
        : parent === 'Deformer' ? ['Indexes','Weights','Transform','TransformLink','Mode'].includes(name) : false
      if (!keep) return { next: end }
      const properties: Value[] = []
      let p = start
      const requireBytes = (size: number) => { if (p+size > start+length) throw Error('FBX属性被截断') }
      for (let n = 0; n < count; n++) {
        requireBytes(1)
        const type = String.fromCharCode(bytes[p++])
        if ('Y C I F D L'.split(' ').includes(type)) {
          const size = type === 'C' ? 1 : type === 'Y' ? 2 : ['I','F'].includes(type) ? 4 : 8
          requireBytes(size)
          const value = type === 'C' ? data.getUint8(p) : type === 'Y' ? data.getInt16(p,true) : type === 'I' ? data.getInt32(p,true) : type === 'F' ? data.getFloat32(p,true) : type === 'D' ? data.getFloat64(p,true) : Number(data.getBigInt64(p,true))
          if (type === 'L' && !Number.isSafeInteger(value)) throw Error('FBX对象ID超限')
          properties.push(value); p += size
        } else if (type === 'S' || type === 'R') {
          requireBytes(4); const size = data.getUint32(p,true); p+=4; requireBytes(size)
          properties.push(type === 'S' ? decoder.decode(bytes.subarray(p,p+size)) : {length:size}); p += size
        } else if (['f','d','i','l','b','c'].includes(type)) {
          requireBytes(12)
          const items = data.getUint32(p,true), encoding = data.getUint32(p+4,true), stored = data.getUint32(p+8,true)
          p += 12; requireBytes(stored)
          if (items > maxArrayValues) throw Error('FBX数组超过检查预算')
          if (name === 'Vertices') properties.push({length:items})
          else {
            const size = ['d','l'].includes(type) ? 8 : ['f','i'].includes(type) ? 4 : 1
            const expected = items * size
            arrayBytes += expected
            if (arrayBytes > 128*1024*1024 || ![0,1].includes(encoding)) throw Error('FBX蒙皮数组超过预算或压缩类型不支持')
            // A fixed output buffer bounds decompression allocation; output length is validated.
            const raw = encoding ? unzlibSync(bytes.subarray(p,p+stored), { out: new Uint8Array(expected) }) : bytes.subarray(p,p+stored)
            if (raw.length !== expected) throw Error('FBX蒙皮数组长度错误')
            if (encoding) {
              if (stored < 6) throw Error('FBX压缩数组被截断')
              let a = 1, b = 0
              for (const value of raw) { a = (a + value) % 65521; b = (b + a) % 65521 }
              const expectedChecksum = data.getUint32(p + stored - 4, false)
              if (((b * 65536 + a) >>> 0) !== expectedChecksum) throw Error('FBX压缩数组校验失败')
            }
            const a = new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
            properties.push(Array.from({length:items},(_,i)=>type === 'd' ? a.getFloat64(i*8,true) : type === 'f' ? a.getFloat32(i*4,true) : type === 'i' ? a.getInt32(i*4,true) : type === 'l' ? Number(a.getBigInt64(i*8,true)) : a.getUint8(i)))
          }
          p += stored
        } else throw Error('不支持的FBX蒙皮属性')
      }
      if (p !== start+length) throw Error('FBX属性长度不一致')
      const children: Node[] = []
      while (p+header <= end) { const child=readNode(p,name,depth+1); if(child.next<=p || child.next>end)throw Error('FBX子节点边界错误'); p=child.next; if(child.node)children.push(child.node); if(child.terminal)break }
      return { next: end, node:{name,properties,children} }
    }
    const roots: Node[] = []; let offset = 27
    while(offset+header<=bytes.length) { const r=readNode(offset,'');offset=r.next;if(r.node)roots.push(r.node);if(r.terminal)break }
    const objects=roots.find(n=>n.name==='Objects')?.children??[]
    const links=(roots.find(n=>n.name==='Connections')?.children??[]).filter(n=>n.name==='C').map(n=>({from:n.properties[1],to:n.properties[2]}))
    const byId=new Map(objects.map(n=>[n.properties[0],n]))
    const parents = new Map<string, string>()
    for (const link of links) if (byId.get(link.from)?.name === 'Model' && byId.get(link.to)?.name === 'Model') {
      if (parents.has(String(link.from))) throw Error('骨骼节点存在多个父节点')
      parents.set(String(link.from), String(link.to))
    }
    const seeds: { id: string; meshIds: string[]; bones: string[] }[] = []
    const arr=(n:Node,key:string) => { const v=n.children.find(c=>c.name===key)?.properties[0];return Array.isArray(v)?v:undefined }
    for(const skin of objects.filter(n=>n.name==='Deformer' && n.properties[2]==='Skin')) {
      const clusters=links.filter(l=>l.to===skin.properties[0]).map(l=>byId.get(l.from)).filter((n):n is Node=>n?.name==='Deformer' && n.properties[2]==='Cluster')
      const geometries=links.filter(l=>l.from===skin.properties[0]).map(l=>byId.get(l.to)).filter((n):n is Node=>n?.name==='Geometry')
      const boneIds = new Set(clusters.flatMap(c => links.filter(l => l.to === c.properties[0] && byId.get(l.from)?.name === 'Model').map(l => String(l.from))))
      // Include connected unweighted LimbNodes, but not arbitrary scene groups or mesh nodes.
      const limbIds = new Set(objects.filter(n => n.name === 'Model' && n.properties[2] === 'LimbNode').map(n => String(n.properties[0])))
      let expanded = true
      while (expanded) {
        expanded = false
        for (const [child, parent] of parents) if ((boneIds.has(child) && limbIds.has(parent)) || (boneIds.has(parent) && limbIds.has(child))) {
          if (!boneIds.has(child) || !boneIds.has(parent)) { boneIds.add(child); boneIds.add(parent); expanded = true }
        }
      }
      const seed = { id: 'skin-' + skin.properties[0], meshIds: [] as string[], bones: [...boneIds] }
      seeds.push(seed)
      if(!geometries.length)throw Error('Skin没有关联Geometry')
      for(const geometry of geometries) {
        const verts=geometry.children.find(n=>n.name==='Vertices')?.properties[0]
        if(!verts || typeof verts!=='object' || Array.isArray(verts) || verts.length%3)throw Error('蒙皮Geometry缺少有效顶点数量')
        const count=verts.length/3, values=new Map<number,WeightInfluence[]>(), bindingErrors:string[]=[]
        if(!clusters.length)bindingErrors.push('Skin没有Cluster骨骼影响')
        for(const [joint,c]of clusters.entries()) {
          const indices=arr(c,'Indexes')??[], weights=arr(c,'Weights')??[]
          if(indices.length!==weights.length)throw Error('Cluster索引和权重数量不一致')
          const boneLinks=links.filter(l=>l.to===c.properties[0] && byId.get(l.from)?.name==='Model')
          if(boneLinks.length!==1)bindingErrors.push('Cluster没有唯一的有效骨骼节点')
          for(const key of ['Transform','TransformLink']) {const a=arr(c,key);if(!a || a.length!==16 || !a.every(Number.isFinite))bindingErrors.push(key+'矩阵缺失或数值无效');else if(new Matrix4().fromArray(a).determinant()===0)bindingErrors.push(key+'矩阵不可逆')}
          for(let i=0;i<indices.length;i++) { const v=indices[i];if(!Number.isInteger(v)||v<0||v>=count){bindingErrors.push('Cluster引用越界顶点');continue}const list=values.get(v)??[];list.push({joint,weight:weights[i]});values.set(v,list) }
        }
        seed.meshIds.push('skin-'+skin.properties[0]+'-geometry-'+geometry.properties[0])
        meshes.push(auditWeightMesh({id:'skin-'+skin.properties[0]+'-geometry-'+geometry.properties[0],source:'fbx_cluster',vertexCount:count,jointCount:clusters.length,bindingErrors:[...new Set(bindingErrors)],influences:v=>values.get(v)??null}))
      }
    }
    return summarizeSkinWeights('fbx_cluster',meshes,undefined,buildArmatureAudits(seeds, parents))
  } catch(error) { return summarizeSkinWeights('fbx_cluster',meshes,error instanceof Error?error.message:'FBX源权重读取失败') }
}
