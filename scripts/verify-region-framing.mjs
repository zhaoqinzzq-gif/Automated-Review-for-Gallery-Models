import assert from 'node:assert/strict'
import { Plane, Vector3 } from 'three'
import { adjustedRegionCamera, regionPlaneCorners } from '../src/regionInspectionCamera.ts'
import { restoreInspectionCamera, saveInspectionCamera } from '../src/inspectionCamera.ts'
const surfacePlane=new Plane(new Vector3(0,0,1),0)
const index={firstHit(ray){const point=ray.intersectPlane(surfacePlane,new Vector3());return point?{point,normal:new Vector3(0,0,1),meshName:'synthetic planar region',triangle:0}:undefined}}
const base={position:[0,0,5],quaternion:[0,0,0,1],up:[0,1,0],fov:32,aspect:1,near:.001,far:100}
const records=[base,{...base,aspect:720/460,view:{fullWidth:720,fullHeight:460,offsetX:312,offsetY:163,width:96,height:110}},{...base,position:[0,0,.2],fov:40}]
for(const saved of records){
 const camera=restoreInspectionCamera(saved)
 const corners=regionPlaneCorners(camera,new Vector3(0,0,0))
 const before=JSON.stringify(saved)
 for(const focusX of [.1,.5,.9]){
  let current=saved
  for(const [yaw,pitch] of [[25,-12],[-20,16],[15,8]]){
   const result=adjustedRegionCamera(index,current,saved,{yaw,pitch,zoom:1,focusX,focusY:.5,reason:'inspect occlusion while keeping full region'})
   for(const point of corners){const projected=point.clone().project(result.camera);assert.ok(Math.abs(projected.x)<=1.000001&&Math.abs(projected.y)<=1.000001,'Original region clipped by focus or repeated motion');assert.ok(projected.z>=-1&&projected.z<=1)}
   current=saveInspectionCamera(result.camera)
  }
 }
 assert.equal(JSON.stringify(saved),before)
 assert.throws(()=>adjustedRegionCamera(index,saved,saved,{yaw:20,pitch:0,zoom:.9,focusX:.5,focusY:.5,reason:'zoom'}),/不允许拉近/)
}
assert.throws(()=>adjustedRegionCamera({firstHit(){return undefined}},base,base,{yaw:20,pitch:0,zoom:1,focusX:.5,focusY:.5,reason:'missing target'}),/未命中/)
console.log('PASS region corners remain in frame across crop projections, scales, off-center focus and repeated moves; no narrowing, no mutated source, no invented target')

