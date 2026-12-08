import { deflateSync } from 'node:zlib'
function glb({weights=[1,0,0,0],joint=0,extra=false,normalized=false,sparse=false,animated=true,skinned=true}={}) {
 const chunks=[],bufferViews=[],accessors=[]
 let length=0
 const add=(array,type,componentType,normalize=false,sparseOnly=false)=>{
  while(length%4){chunks.push(Buffer.alloc(1));length++}
  const buf=Buffer.from(array.buffer,array.byteOffset,array.byteLength),view=bufferViews.length
  bufferViews.push({buffer:0,byteOffset:length,byteLength:buf.length});chunks.push(buf);length+=buf.length
  const size={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type]
  accessors.push({bufferView:view,componentType,count:array.length/size,type,...(normalize?{normalized:true}:{})})
  if(sparseOnly) {
   const indexView=bufferViews.length
   bufferViews.push({buffer:0,byteOffset:length,byteLength:3});chunks.push(Buffer.from([0,1,2]));length+=3
   const a=accessors.at(-1);delete a.bufferView;a.sparse={count:3,indices:{bufferView:indexView,componentType:5121},values:{bufferView:view}}
  }
  return accessors.length-1
 }
 const position=add(new Float32Array([0,0,0,1,0,0,0,1,0]),'VEC3',5126)
 accessors[position].min=[0,0,0];accessors[position].max=[1,1,0]
 const attributes={POSITION:position}
 if(skinned){attributes.JOINTS_0=add(new Uint16Array([joint,0,0,0,joint,0,0,0,joint,0,0,0]),'VEC4',5123);attributes.WEIGHTS_0=add(normalized?new Uint8Array([...weights,...weights,...weights]):new Float32Array([...weights,...weights,...weights]),'VEC4',normalized?5121:5126,normalized,sparse)}
 if(extra){attributes.JOINTS_1=add(new Uint16Array([1,0,0,0,1,0,0,0,1,0,0,0]),'VEC4',5123);attributes.WEIGHTS_1=add(new Float32Array([.5,0,0,0,.5,0,0,0,.5,0,0,0]),'VEC4',5126)}
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Root',children:[1,2,3]},{name:'Joint'},{name:'Surface',mesh:0,...(skinned?{skin:0}:{})},{name:'JointB'}],meshes:[{primitives:[{attributes}]}],...(skinned?{skins:[{joints:[1,3]}]}:{}),accessors,bufferViews,buffers:[]}
 if(animated){const times=add(new Float32Array([0,1]),'SCALAR',5126);accessors[times].min=[0];accessors[times].max=[1];const movement=add(new Float32Array([0,0,0,0,0,2]),'VEC3',5126);json.animations=[{name:'JointMove',samplers:[{input:times,output:movement,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:1,path:'translation'}}]}]}
 while(length%4){chunks.push(Buffer.alloc(1));length++}
 json.buffers=[{byteLength:length}]
 let text=Buffer.from(JSON.stringify(json));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)])
 const bin=Buffer.concat(chunks),head=Buffer.alloc(20);head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+text.length+bin.length,8);head.writeUInt32LE(text.length,12);head.writeUInt32LE(0x4e4f534a,16)
 const bh=Buffer.alloc(8);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4)
 return Buffer.concat([head,text,bh,bin])
}
function fbx(weights=[1,1,1],compressed=true,wide=false) {
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
 const prop=v=>{
  if(typeof v==='string'){const t=Buffer.from(v),b=Buffer.alloc(5);b.write('S');b.writeUInt32LE(t.length,1);return Buffer.concat([b,t])}
  if(typeof v==='number'){const b=Buffer.alloc(9);b.write('L');b.writeBigInt64LE(BigInt(v),1);return b}
  const {values,type}=v,size=type==='d'?8:4,raw=Buffer.alloc(values.length*size)
  values.forEach((x,i)=>type==='d'?raw.writeDoubleLE(x,i*size):raw.writeInt32LE(x,i*size))
  const payload=compressed?deflateSync(raw):raw,h=Buffer.alloc(13);h.write(type);h.writeUInt32LE(values.length,1);h.writeUInt32LE(compressed?1:0,5);h.writeUInt32LE(payload.length,9);return Buffer.concat([h,payload])
 }
 const nd=(name,properties=[],children=[])=>({name,properties,children})
 const a=(values,type='d')=>({values,type})
 const cluster=nd('Deformer',[30,'Cluster','Cluster'],[nd('Indexes',[a([0,1,2],'i')]),nd('Weights',[a(weights)]),nd('Transform',[a(identity)]),nd('TransformLink',[a(identity)])])
 const nodes=[nd('Objects',[],[nd('Geometry',[10,'Surface','Mesh'],[nd('Vertices',[a([0,0,0,1,0,0,0,1,0])]),nd('PolygonVertexIndex',[a([0,1,-3],'i')])]),nd('Deformer',[20,'Skin','Skin']),cluster,nd('Model',[40,'Joint','LimbNode']),nd('Model',[50,'Surface','Mesh'])]),nd('Connections',[],[nd('C',['OO',20,10]),nd('C',['OO',30,20]),nd('C',['OO',40,30]),nd('C',['OO',40,0]),nd('C',['OO',50,0]),nd('C',['OO',10,50])])]
 const header=wide?25:13
 const encode=(n,start)=>{
  const name=Buffer.from(n.name),properties=Buffer.concat(n.properties.map(prop)),h=Buffer.alloc(header)
  let cursor=start+header+name.length+properties.length;const children=[]
  for(const c of n.children){const b=encode(c,cursor);children.push(b);cursor+=b.length}
  if(n.children.length){children.push(Buffer.alloc(header));cursor+=header}
  if(wide){h.writeBigUInt64LE(BigInt(cursor));h.writeBigUInt64LE(BigInt(n.properties.length),8);h.writeBigUInt64LE(BigInt(properties.length),16)}else{h.writeUInt32LE(cursor);h.writeUInt32LE(n.properties.length,4);h.writeUInt32LE(properties.length,8)}
  h[header-1]=name.length;return Buffer.concat([h,name,properties,...children])
 }
 const h=Buffer.alloc(27);h.write('Kaydara FBX Binary  \0\x1a\0','binary');h.writeUInt32LE(wide?7500:7400,23)
 let cursor=27;const pieces=[h];for(const n of nodes){const b=encode(n,cursor);pieces.push(b);cursor+=b.length}pieces.push(Buffer.alloc(header));return Buffer.concat(pieces)
}

export { glb, fbx }
