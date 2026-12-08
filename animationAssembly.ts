import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { InterpolateLinear, InterpolateDiscrete, PropertyBinding } from 'three'
import type { AnimationEntry } from './tripoAnimations.ts'
type Track = { node: string; path: string; times: Float32Array; values: Float32Array; interpolation: string }
type Clip = { name: string; tracks: Track[] }
export function readGlb(bytes:Buffer) {
  if(bytes.length<28||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('需要完整的GLB 2.0文件。')
  let json:any,bin:Buffer|undefined
  for(let offset=12;offset<bytes.length;){if(offset+8>bytes.length)throw Error('GLB块被截断。');const size=bytes.readUInt32LE(offset),type=bytes.readUInt32LE(offset+4);if(size%4||offset+8+size>bytes.length)throw Error('GLB块长度无效。');const part=bytes.subarray(offset+8,offset+8+size);if(type===0x4e4f534a){if(json)throw Error('重复JSON块');json=JSON.parse(part.toString())}else if(type===0x004e4942){if(bin)throw Error('重复BIN块');bin=part}offset+=8+size}
  if(!json||!bin||json.buffers?.length!==1||json.buffers[0].uri||json.buffers[0].byteLength>bin.length)throw Error('仅支持单内嵌buffer的GLB。')
  return {json,bin}
}
function readClips(bytes:Buffer):Clip[] {
  if(bytes.subarray(0,4).toString()==='glTF'){
    const {json,bin}=readGlb(bytes)
    const accessor=(index:number,type:string)=>{const a=json.accessors?.[index],v=json.bufferViews?.[a?.bufferView];const width={SCALAR:1,VEC3:3,VEC4:4}[type];if(!width||!a||a.type!==type||a.componentType!==5126||a.normalized||a.sparse||!v||v.buffer!==0||v.extensions||!Number.isSafeInteger(a.count)||a.count<1||a.count>1000000)throw Error('动画GLB accessor不支持或无效。');const stride=v.byteStride??width*4,start=(v.byteOffset??0)+(a.byteOffset??0),end=start+(a.count-1)*stride+width*4;if(stride<width*4||start<0||end>bin.length||end>(v.byteOffset??0)+v.byteLength)throw Error('动画GLB数据越界。');return Float32Array.from({length:a.count*width},(_,i)=>bin.readFloatLE(start+Math.floor(i/width)*stride+i%width*4))}
    return (json.animations??[]).map((a:any)=>({name:a.name??'',tracks:(a.channels??[]).map((c:any)=>{const s=a.samplers[c.sampler],p=c.target.path,n=json.nodes?.[c.target.node]?.name;if(!n||!['translation','rotation','scale'].includes(p)||!['LINEAR','STEP'].includes(s.interpolation??'LINEAR'))throw Error('动画包含无名目标、形变或不支持的插值，未合并。');return{node:n,path:p,times:accessor(s.input,'SCALAR'),values:accessor(s.output,p==='rotation'?'VEC4':'VEC3'),interpolation:s.interpolation??'LINEAR'}})}))
  }
  if(!bytes.subarray(0,23).toString().startsWith('Kaydara FBX Binary'))throw Error('动画格式暂只支持二进制FBX和GLB，未猜测或静默丢弃。')
  // Animation-only FBX has no materials/images; the loader does not fetch anything.
  // Fail closed if it tries to load texture/mesh data in a server environment.
  if(['Video','Texture','FileName','RelativeFilename','Content'].some(name=>bytes.includes(Buffer.from(name))))throw Error('动画FBX包含图像或外部资源字段，拒绝在服务端加载。')
  let root
  try{root=new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,'')}catch{throw Error('FBX动画读取失败；仅支持可独立读取的骨架动画资产。')}
  let hasMesh=false;root.traverse(o=>{if('isMesh'in o&&o.isMesh)hasMesh=true})
  if(hasMesh)throw Error('动画资产包含额外网格，不能直接作为骨架片段合并。')
  return root.animations.map(c=>({name:c.name,tracks:c.tracks.map(t=>{const parsed=PropertyBinding.parseTrackName(t.name),p={position:'translation',quaternion:'rotation',scale:'scale'}[parsed.propertyName];if(!p||!parsed.nodeName||parsed.objectName||parsed.propertyIndex!==undefined||(t.getInterpolation()!==InterpolateLinear&&t.getInterpolation()!==InterpolateDiscrete))throw Error('动画轨道或插值不受支持。');return{node:parsed.nodeName,path:p,times:Float32Array.from(t.times),values:Float32Array.from(t.values),interpolation:t.getInterpolation()===InterpolateDiscrete?'STEP':'LINEAR'}})}))
}
export function combineAnimations(base:Buffer,assets:Array<{entry:AnimationEntry;bytes:Buffer}>) {
  const {json,bin}=readGlb(base)
  if(!json.skins?.length||!json.nodes?.length)throw Error('目标GLB没有骨骼蒙皮，不能合并动画。')
  const members=new Set<number>();for(const skin of json.skins)for(const n of skin.joints??[])members.add(n)
  // Permit transform ancestors but never bind an animation to an unrelated same-name mesh.
  let changed=true;while(changed){changed=false;for(const [i,n]of json.nodes.entries())if(!members.has(i)&&(n.children??[]).some((c:number)=>members.has(c))){members.add(i);changed=true}}
  const match=(name:string)=>{const found=json.nodes.map((n:any,i:number)=>({n,i})).filter(({n,i}:{n:any;i:number})=>members.has(i)&&(n.name===name||PropertyBinding.sanitizeNodeName(n.name??'')===name));if(found.length!==1)throw Error(`动画骨骼无法唯一匹配：${name.slice(0,80)}；未导入不完整动画。`);return found[0].i}
  const parts:Buffer[]=[bin];let length=bin.length;json.bufferViews??=[];json.accessors??=[];json.animations??=[]
  const names=new Set(json.animations.map((a:any)=>a.name));const reports:Array<{id:string;name:string;clips:Array<{name:string;duration:number;tracks:number}>}>=[]
  const add=(array:Float32Array,type:string,minmax=false)=>{const b=Buffer.from(array.buffer,array.byteOffset,array.byteLength),offset=length;parts.push(b);length+=b.length;const pad=(4-length%4)%4;if(pad){parts.push(Buffer.alloc(pad));length+=pad}const view=json.bufferViews.length;json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:b.length});const index=json.accessors.length;json.accessors.push({bufferView:view,componentType:5126,count:array.length/(type==='SCALAR'?1:type==='VEC4'?4:3),type,...(minmax?{min:[array[0]],max:[array[array.length-1]]}:{})});return index}
  for(const asset of assets){const clips=readClips(asset.bytes);if(!clips.length||clips.length>64)throw Error('动画资源实际没有片段或超过64片段预算。');const report={id:asset.entry.id,name:asset.entry.name,clips:[] as Array<{name:string;duration:number;tracks:number}>};for(const [index,c]of clips.entries()){
    if(!c.tracks.length||c.tracks.length>2048)throw Error('动画轨道为空或超出预算。')
    let name=c.name||asset.entry.name||`动画 ${index+1}`;const original=name;let suffix=1;while(names.has(name))name=`${original} [${asset.entry.id.slice(0,8)}-${suffix++}]`;names.add(name)
    const a:any={name,samplers:[],channels:[],extras:{sourceAnimationId:asset.entry.id,sourceName:asset.entry.name,assembly:'local-existing-animation-v1'}};const targets=new Set<string>();let duration=0
    for(const t of c.tracks){const width=t.path==='rotation'?4:3;if(!t.times.length||t.times.length>1000000||t.values.length!==t.times.length*width||!Array.from(t.times).every((v,i)=>Number.isFinite(v)&&v>=0&&(i===0||v>t.times[i-1]))||!Array.from(t.values).every(Number.isFinite))throw Error('动画时间或轨道值无效。');const node=match(t.node),key=node+':'+t.path;if(targets.has(key))throw Error('同一片段重复驱动同一骨骼属性。');targets.add(key);duration=Math.max(duration,t.times[t.times.length-1]);a.channels.push({sampler:a.samplers.length,target:{node,path:t.path}});a.samplers.push({input:add(t.times,'SCALAR',true),output:add(t.values,t.path==='rotation'?'VEC4':'VEC3'),interpolation:t.interpolation})}
    if(!(duration>0))throw Error('动画片段没有正时长。');json.animations.push(a);report.clips.push({name,duration,tracks:c.tracks.length})
  }reports.push(report)}
  json.buffers[0].byteLength=length;const j=Buffer.from(JSON.stringify(json)),jp=Buffer.concat([j,Buffer.alloc((4-j.length%4)%4,32)]),bp=Buffer.concat(parts);const h=Buffer.alloc(12),jh=Buffer.alloc(8),bh=Buffer.alloc(8);h.writeUInt32LE(0x46546c67);h.writeUInt32LE(2,4);h.writeUInt32LE(28+jp.length+bp.length,8);jh.writeUInt32LE(jp.length);jh.writeUInt32LE(0x4e4f534a,4);bh.writeUInt32LE(bp.length);bh.writeUInt32LE(0x004e4942,4);const bytes=Buffer.concat([h,jh,jp,bh,bp]);readGlb(bytes);return{bytes,reports,totalClips:json.animations.length}
}
