import { Plane, Ray, Raycaster, Vector2, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import type { InspectionCamera } from './issueEvidence.ts'
import type { CameraAdjustment } from './localInspection.ts'
import type { SurfaceIndex } from './localViewPlanner.ts'
import { adjustedInspectionCamera, restoreInspectionCamera } from './inspectionCamera.ts'

export function regionPlaneCorners(camera: PerspectiveCamera, surfacePoint: Vector3) {
  const plane = new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), surfacePoint)
  const caster = new Raycaster()
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([horizontal, vertical]) => {
    caster.setFromCamera(new Vector2(horizontal, vertical), camera)
    const point = caster.ray.intersectPlane(plane, new Vector3())
    if (!point) throw new Error('无法计算关键部位原取景范围')
    return point
  })
}

export function adjustedRegionCamera(index: SurfaceIndex, saved: InspectionCamera, reference: InspectionCamera, adjustment: CameraAdjustment) {
  if (adjustment.zoom < 1) throw new Error('质量观察不允许拉近关键部位镜头')
  const original = restoreInspectionCamera(saved)
  const region = restoreInspectionCamera(reference)
  const caster = new Raycaster()
  let anchor: ReturnType<SurfaceIndex['firstHit']>
  for (const [horizontal, vertical] of [[0, 0], [-.4, 0], [.4, 0], [0, -.4], [0, .4]]) {
    caster.setFromCamera(new Vector2(horizontal, vertical), region)
    anchor = index.firstHit(caster.ray)
    if (anchor) break
  }
  if (!anchor) throw new Error('原关键部位机位未命中表面，保留原图而不猜测新焦点')
  const corners = regionPlaneCorners(region, anchor.point)
  const center = corners.reduce((sum, point) => sum.add(point), new Vector3()).multiplyScalar(.25)
  const regionSpan = Math.max(corners[0].distanceTo(corners[1]), corners[1].distanceTo(corners[2]))
  const currentCorners = regionPlaneCorners(original, center)
  const currentSpan = Math.max(currentCorners[0].distanceTo(currentCorners[1]), currentCorners[1].distanceTo(currentCorners[2]))
  const result = adjustedInspectionCamera(index, saved, adjustment)
  const camera = result.camera
  const outward = camera.getWorldDirection(new Vector3()).negate()
  const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
  const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
  const tangent = Math.tan(camera.fov * Math.PI / 360)
  let distance = Math.max(regionSpan, currentSpan) * adjustment.zoom / (2 * tangent)
  for (const point of corners) {
    const relative = point.clone().sub(center)
    distance = Math.max(distance, relative.dot(outward) + Math.abs(relative.dot(right)) / (tangent * camera.aspect), relative.dot(outward) + Math.abs(relative.dot(up)) / tangent)
  }
  if (!(distance > 1e-7) || !Number.isFinite(distance)) throw new Error('关键部位景别约束无效')
  camera.position.copy(center).addScaledVector(outward, distance)
  camera.near = Math.max(distance * .0005, 1e-7)
  camera.far = Math.max(camera.far, distance * 10)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  const probeDirection = camera.position.clone().sub(result.hit.point).normalize()
  const probeDistance = camera.position.distanceTo(result.hit.point)
  const blocked = index.firstHit(new Ray(result.hit.point.clone().addScaledVector(probeDirection, probeDistance * .002), probeDirection))
  if (blocked && blocked.point.distanceTo(result.hit.point) < probeDistance * .998) throw new Error('保留完整部位的新机位受遮挡，不穿过模型强行拍摄')
  return result
}

