import { PerspectiveCamera, Ray, Raycaster, Vector2, Vector3 } from 'three'
import type { ImageBounds, InspectionCamera } from './issueEvidence.ts'
import type { CameraAdjustment } from './localInspection.ts'
import type { SurfaceIndex } from './localViewPlanner.ts'

export function saveInspectionCamera(camera: PerspectiveCamera): InspectionCamera {
  return { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), up: camera.up.toArray(), fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far, view: camera.view?.enabled ? { fullWidth: camera.view.fullWidth, fullHeight: camera.view.fullHeight, offsetX: camera.view.offsetX, offsetY: camera.view.offsetY, width: camera.view.width, height: camera.view.height } : undefined }
}

export function restoreInspectionCamera(saved: InspectionCamera) {
  if (![...saved.position, ...saved.quaternion, ...saved.up, saved.fov, saved.aspect, saved.near, saved.far].every(Number.isFinite) || saved.position.length !== 3 || saved.quaternion.length !== 4 || saved.up.length !== 3 || saved.fov <= 0 || saved.fov >= 180 || saved.aspect <= 0 || saved.near <= 0 || saved.far <= saved.near) throw new Error('局部摄像机参数无效')
  const camera = new PerspectiveCamera(saved.fov, saved.aspect, saved.near, saved.far)
  camera.position.fromArray(saved.position)
  camera.quaternion.fromArray(saved.quaternion).normalize()
  camera.up.fromArray(saved.up)
  if (saved.view) {
    const view = saved.view
    if (!Object.values(view).every(Number.isFinite) || view.fullWidth <= 0 || view.fullHeight <= 0 || view.width <= 0 || view.height <= 0) throw new Error('局部摄像机取景参数无效')
    camera.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height)
  }
  camera.updateMatrixWorld(true)
  return camera
}

export function cropInspectionCamera(saved: InspectionCamera, bounds: ImageBounds) {
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0 || bounds.x + bounds.width > 1.001 || bounds.y + bounds.height > 1.001) throw new Error('缺陷取景范围无效')
  const camera = restoreInspectionCamera(saved)
  const parent = saved.view ?? { fullWidth: saved.aspect * 1000, fullHeight: 1000, offsetX: 0, offsetY: 0, width: saved.aspect * 1000, height: 1000 }
  const width = Math.min(1, bounds.width * 1.12)
  const height = Math.min(1, bounds.height * 1.12)
  const left = Math.max(0, Math.min(1 - width, bounds.x + bounds.width / 2 - width / 2))
  const top = Math.max(0, Math.min(1 - height, bounds.y + bounds.height / 2 - height / 2))
  camera.setViewOffset(parent.fullWidth, parent.fullHeight, parent.offsetX + left * parent.width, parent.offsetY + top * parent.height, width * parent.width, height * parent.height)
  return camera
}

export function adjustedInspectionCamera(index: SurfaceIndex, saved: InspectionCamera, adjustment: CameraAdjustment) {
  const original = restoreInspectionCamera(saved)
  const caster = new Raycaster()
  caster.setFromCamera(new Vector2(adjustment.focusX * 2 - 1, 1 - adjustment.focusY * 2), original)
  const hit = index.firstHit(caster.ray)
  if (!hit) throw new Error('指定观察点没有命中模型，未猜测其他部位')
  const outward = original.position.clone().sub(hit.point).normalize()
  const right = new Vector3(1, 0, 0).applyQuaternion(original.quaternion).normalize()
  right.addScaledVector(outward, -right.dot(outward)).normalize()
  const up = new Vector3().crossVectors(outward, right).normalize()
  const yaw = adjustment.yaw * Math.PI / 180
  const pitch = adjustment.pitch * Math.PI / 180
  const direction = outward.clone().multiplyScalar(Math.cos(yaw) * Math.cos(pitch)).addScaledVector(right, Math.sin(yaw) * Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)).normalize()
  const depth = hit.point.clone().sub(original.position).dot(original.getWorldDirection(new Vector3()))
  const parent = original.view
  const spanY = 2 * depth * Math.tan(original.fov * Math.PI / 360) * (parent?.enabled ? parent.height / parent.fullHeight : 1)
  const spanX = 2 * depth * Math.tan(original.fov * Math.PI / 360) * original.aspect * (parent?.enabled ? parent.width / parent.fullWidth : 1)
  const distance = Math.max(spanX, spanY) * adjustment.zoom / (2 * Math.tan(16 * Math.PI / 180))
  if (!(distance > 1e-7)) throw new Error('目标表面深度异常，无法可靠调整机位')
  const camera = new PerspectiveCamera(32, 1, Math.max(distance * 0.0005, 1e-7), Math.max(original.far, distance * 10))
  camera.position.copy(hit.point).addScaledVector(direction, distance)
  camera.up.copy(up)
  camera.lookAt(hit.point)
  camera.updateMatrixWorld(true)
  const reverseProbe = index.firstHit(new Ray(hit.point.clone().addScaledVector(direction, distance * 0.002), direction))
  if (reverseProbe && reverseProbe.point.distanceTo(hit.point) < distance * 0.998) throw new Error('请求的机位路径被模型遮挡，未穿过表面拍摄')
  return { camera, hit }
}
