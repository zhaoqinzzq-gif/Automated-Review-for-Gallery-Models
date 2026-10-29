import { surfaceSnapshot } from './surfaceSnapshot.ts'
import { Box3, DoubleSide, Matrix3, Mesh, PerspectiveCamera, Ray, Raycaster, Sphere, Vector2, Vector3 } from 'three'
import type { Matrix4, Object3D } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { IssueLocation } from './issueEvidence.ts'

export type SurfaceSample = { point: Vector3; normal: Vector3; meshName: string; triangle: number; uv?: number[] }
export type ViewMeasurement = { position: number[]; visibleFraction: number; frontality: number; coverage: number; score: number }
export type LocalViewPlan = {
  status: 'sampled_surface_only' | 'partial' | 'unlocated'
  reason: string
  samples: SurfaceSample[]
  target?: number[]
  radius?: number
  normalCoherence?: number
  baseline?: ViewMeasurement
  selected?: ViewMeasurement
  selectedOriginal?: boolean
  candidateCount: number
  missedRays: number
}

export async function buildSurfaceIndex(root: Object3D, onProgress?: (message: string) => void) {
  root.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  root.traverseVisible((object) => { if (object instanceof Mesh) meshes.push(object) })
  const entries: Array<{ mesh: Mesh; tree: MeshBVH; inverse: Matrix4; normalMatrix: Matrix3 }> = []
  for (const mesh of meshes) {
    if (!mesh.geometry.getAttribute('position')?.count) continue
    if (Math.abs(mesh.matrixWorld.determinant()) < 1e-12) throw new Error('模型包含不可逆的缩放变换，无法可靠定位表面。')
    onProgress?.(`建立网格空间索引 ${entries.length + 1}/${meshes.length}`)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    const deformed = 'isSkinnedMesh' in mesh || mesh.morphTargetInfluences?.some(weight => weight !== 0)
    const geometry = deformed ? surfaceSnapshot(mesh) : mesh.geometry
    // BVH and snapshot are CPU-only and owned by this short-lived index.
    const tree = new MeshBVH(geometry, { indirect: true })
    entries.push({ mesh, tree, inverse: mesh.matrixWorld.clone().invert(), normalMatrix: new Matrix3().getNormalMatrix(mesh.matrixWorld) })
  }
  const materials = meshes.flatMap((mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material])
  const transparencyApproximation = materials.some((material) => material.transparent || material.alphaTest > 0 || ('alphaMap' in material && !!material.alphaMap))
  const localRay = new Ray()
  const worldPoint = new Vector3()
  function firstHit(ray: Ray): SurfaceSample | undefined {
    let nearestDistance = Infinity
    let nearest: SurfaceSample | undefined
    for (const entry of entries) {
      localRay.copy(ray).applyMatrix4(entry.inverse)
      const hit = entry.tree.raycastFirst(localRay, DoubleSide)
      if (!hit?.face) continue
      worldPoint.copy(hit.point).applyMatrix4(entry.mesh.matrixWorld)
      const distance = worldPoint.distanceToSquared(ray.origin)
      if (distance >= nearestDistance) continue
      nearestDistance = distance
      nearest = { point: worldPoint.clone(), normal: hit.face.normal.clone().applyNormalMatrix(entry.normalMatrix), meshName: entry.mesh.name, triangle: hit.faceIndex ?? -1, uv: hit.uv?.toArray() }
    }
    return nearest
  }
  return { firstHit, transparencyApproximation, meshCount: entries.length }
}

export type SurfaceIndex = Awaited<ReturnType<typeof buildSurfaceIndex>>

export function measureSurfaceView(index: SurfaceIndex, samples: SurfaceSample[], camera: PerspectiveCamera, tolerance: number): ViewMeasurement {
  camera.updateMatrixWorld(true)
  const ray = new Ray()
  const projected = new Vector3()
  let visible = 0
  let frontality = 0
  let covered = 0
  for (const sample of samples) {
    projected.copy(sample.point).project(camera)
    if (Math.abs(projected.x) > 0.98 || Math.abs(projected.y) > 0.98 || projected.z < -1 || projected.z > 1) continue
    covered += 1
    ray.set(camera.position, sample.point.clone().sub(camera.position).normalize())
    const hit = index.firstHit(ray)
    if (!hit || hit.point.distanceTo(sample.point) > tolerance) continue
    visible += 1
    frontality += Math.max(0, sample.normal.dot(ray.direction.clone().negate()))
  }
  const denominator = Math.max(samples.length, 1)
  const visibleFraction = visible / denominator
  const incidence = frontality / denominator
  return { position: camera.position.toArray(), visibleFraction, frontality: incidence, coverage: covered / denominator, score: visibleFraction * 0.65 + incidence * 0.35 }
}

export function cameraForLocalView(position: number[], target: number[], radius: number) {
  const camera = new PerspectiveCamera(36, 1, Math.max(radius * 0.001, 1e-6), Math.max(radius * 100, 1))
  camera.position.fromArray(position)
  const direction = camera.position.clone().sub(new Vector3().fromArray(target)).normalize()
  camera.up.set(0, 1, 0)
  if (Math.abs(direction.dot(camera.up)) > 0.97) camera.up.set(0, 0, 1)
  camera.lookAt(new Vector3().fromArray(target))
  camera.updateMatrixWorld(true)
  return camera
}

export function planLocalView(index: SurfaceIndex, sourceCamera: PerspectiveCamera, location: IssueLocation, anchors: number[][] = []): LocalViewPlan {
  const samples: SurfaceSample[] = []
  const raycaster = new Raycaster()
  sourceCamera.updateMatrixWorld(true)
  let missedRays = 0
  for (let row = 0; row < 7; row += 1) {
    for (let column = 0; column < 7; column += 1) {
      const imageX = location.x + location.width * (column + 0.5) / 7
      const imageY = location.y + location.height * (row + 0.5) / 7
      raycaster.setFromCamera(new Vector2(imageX * 2 - 1, 1 - imageY * 2), sourceCamera)
      const hit = index.firstHit(raycaster.ray)
      if (hit) {
        if (hit.normal.dot(raycaster.ray.direction) > 0) hit.normal.negate()
        samples.push(hit)
      } else missedRays += 1
    }
  }
  // Geometry openings have no surface at the centre. Seed from adjacent verified rim points.
  for(const xyz of anchors){if(xyz.length!==3||!xyz.every(Number.isFinite))continue;const p=new Vector3().fromArray(xyz).project(sourceCamera);raycaster.setFromCamera(new Vector2(p.x,p.y),sourceCamera);const hit=index.firstHit(raycaster.ray);if(hit){if(hit.normal.dot(raycaster.ray.direction)>0)hit.normal.negate();samples.push(hit)}}
  if (samples.length < 8) return { status: 'unlocated', reason: '候选区域命中表面不足，未猜测部位或机位。', samples, candidateCount: 0, missedRays }
  const distances = samples.map((sample) => sample.point.distanceTo(sourceCamera.position)).sort((left, right) => left - right)
  const medianDistance = distances[Math.floor(distances.length / 2)]
  const expectedSpan = medianDistance * Math.tan(sourceCamera.fov * Math.PI / 360) * Math.max(location.height, location.width * sourceCamera.aspect) * 2
  const localSamples = samples.filter((sample) => Math.abs(sample.point.distanceTo(sourceCamera.position) - medianDistance) <= expectedSpan)
  if (localSamples.length < 8) return { status: 'unlocated', reason: '候选区域深度分散，不能确认同一局部表面。', samples: localSamples, candidateCount: 0, missedRays }
  const sphere = new Box3().setFromPoints(localSamples.map((sample) => sample.point)).getBoundingSphere(new Sphere())
  if (!(sphere.radius > 1e-8)) return { status: 'unlocated', reason: '局部表面范围退化。', samples: localSamples, candidateCount: 0, missedRays }
  const outward = sourceCamera.position.clone().sub(sphere.center).normalize()
  const averageNormal = localSamples.reduce((sum, sample) => sum.add(sample.normal), new Vector3()).multiplyScalar(1 / localSamples.length)
  const coherence = averageNormal.length()
  const up = sourceCamera.up.clone().normalize()
  const right = new Vector3().crossVectors(up, outward).normalize()
  const localUp = new Vector3().crossVectors(outward, right).normalize()
  const distance = sphere.radius / Math.sin(18 * Math.PI / 180) * 1.18
  const tolerance = Math.max(sphere.radius * 0.003, 1e-6)
  const target = sphere.center.toArray()
  const baseline = measureSurfaceView(index, localSamples, sourceCamera, tolerance)
  const directions = [outward.clone()]
  for (const horizontal of [-60, -40, -20, 0, 20, 40, 60]) {
    for (const vertical of [-60, -40, -20, 0, 20, 40, 60]) {
      if (horizontal === 0 && vertical === 0) continue
      directions.push(outward.clone().applyAxisAngle(localUp, horizontal * Math.PI / 180).applyAxisAngle(right, vertical * Math.PI / 180).normalize())
    }
  }
  if (coherence > 0.35 && averageNormal.clone().normalize().dot(outward) > 0.25) directions.push(averageNormal.normalize())
  let selected: ViewMeasurement | undefined
  let bestScore = -Infinity
  for (const direction of directions) {
    const position = sphere.center.clone().addScaledVector(direction, distance)
    const camera = cameraForLocalView(position.toArray(), target, sphere.radius)
    const measurement = measureSurfaceView(index, localSamples, camera, tolerance)
    const score = measurement.score - (1 - direction.dot(outward)) * 0.015
    if (score > bestScore) { selected = measurement; bestScore = score }
  }
  const selectedOriginal = !selected || selected.score <= baseline.score + 0.005 || selected.visibleFraction < baseline.visibleFraction - 0.02
  if (selectedOriginal) selected = baseline
  const partial = selectedOriginal || !selected || selected.visibleFraction < 0.85 || missedRays > 24 || localSamples.length < samples.length * 0.6
  return {
    status: partial ? 'partial' : 'sampled_surface_only',
    reason: selectedOriginal ? '未找到可靠改善的机位，保留原机位；遮挡和部位语义仍需确认。' : partial ? '部分采样点仍不可见或定位不完整；不能据此判定部位已看清。' : '已选取采样表面的较优机位；部位语义和原本遮挡的表面仍未验证。',
    samples: localSamples, target, radius: sphere.radius, normalCoherence: coherence, baseline, selected, selectedOriginal, candidateCount: directions.length, missedRays,
  }
}
