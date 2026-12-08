import { Box3, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Triangle, Vector3 } from 'three'
import type { Material, Object3D } from 'three'

export const evidenceClippingVersion = '2026-11-05-surface-safe-evidence-clipping-v2'
export type EvidenceClipping = {
  version: typeof evidenceClippingVersion
  strategy: 'bounds' | 'surface-distance' | 'intersecting-bounds'
  previousNear: number
  previousFar: number
  near: number
  far: number
  minDepth: number
  maxDepth: number
  surfaceDistance?: number
  frustumMinCosine?: number
  trianglesChecked?: number
}

/** A camera inside the AABB can still be well outside the actual mesh.
 * Find a conservative distance to every drawable surface in the current pose.
 * World-space triangles preserve safety with nonuniform scale and shear.
 */
function nearestSurface(camera: PerspectiveCamera, root: Object3D) {
  root.updateWorldMatrix(true, true)
  const eye = camera.getWorldPosition(new Vector3())
  const triangle = new Triangle(), closest = new Vector3()
  let distance = Infinity, trianglesChecked = 0
  root.traverseVisible(object => {
    if (!(object instanceof Mesh)) return
    const geometry = object.geometry, position = geometry.getAttribute('position'), index = geometry.getIndex()
    if (!position) return
    const count = index ? index.count : position.count
    const start = Math.max(0, geometry.drawRange.start), end = Math.min(count, start + geometry.drawRange.count)
    const ranges = Array.isArray(object.material) ? geometry.groups : [{ start, count: end - start }]
    const instances = object instanceof InstancedMesh ? object.count : 1
    const world = new Matrix4()
    const posed = object instanceof InstancedMesh && object.morphTexture ? new Mesh(geometry, object.material) : object
    for (let instance = 0; instance < instances; instance++) {
      if (object instanceof InstancedMesh) {
        object.getMatrixAt(instance, world); world.premultiply(object.matrixWorld)
        if (object.morphTexture) object.getMorphAt(instance, posed)
      } else world.copy(object.matrixWorld)
      let nearestSquared = Infinity
      for (const range of ranges) {
        for (let i = Math.max(start, range.start); i + 2 < Math.min(end, range.start + range.count); i += 3) {
          posed.getVertexPosition(index ? index.getX(i) : i, triangle.a).applyMatrix4(world)
          posed.getVertexPosition(index ? index.getX(i + 1) : i + 1, triangle.b).applyMatrix4(world)
          posed.getVertexPosition(index ? index.getX(i + 2) : i + 2, triangle.c).applyMatrix4(world)
          triangle.closestPointToPoint(eye, closest)
          nearestSquared = Math.min(nearestSquared, closest.distanceToSquared(eye))
          trianglesChecked++
        }
      }
      // Shader displacement is not included by getVertexPosition. Reserve its full
      // possible offset, so it cannot move a visible surface through the near plane.
      const materials = (Array.isArray(object.material) ? object.material : [object.material]) as Array<Material & { displacementMap?: unknown; displacementScale?: number; displacementBias?: number }>
      let displacement = 0
      for (const material of materials) if (material.displacementMap) {
        const bias = material.displacementBias ?? 0, scale = material.displacementScale ?? 1
        displacement = Math.max(displacement, Math.abs(bias), Math.abs(bias + scale))
      }
      const m = world.elements
      const transformBound = Math.hypot(m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10])
      distance = Math.min(distance, Math.max(0, Math.sqrt(nearestSquared) - displacement * transformBound))
    }
  })
  // The widest actual view ray includes off-axis crops and film offset.
  // Any visible point has depth >= its distance * this cosine.
  let frustumMinCosine = 1
  const ray = new Vector3()
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    ray.set(x, y, 0).applyMatrix4(camera.projectionMatrixInverse).normalize()
    frustumMinCosine = Math.min(frustumMinCosine, -ray.z)
  }
  return { distance, frustumMinCosine, trianglesChecked }
}

/** Preserve position, orientation, FOV and crop; only allocate camera depth. */
export function fitEvidenceClipping(camera: PerspectiveCamera, bounds: Box3, root?: Object3D): EvidenceClipping {
  if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) throw Error('模型包围范围无效，无法设置证据相机裁剪面')
  camera.updateMatrixWorld(true)
  const radius = bounds.getSize(new Vector3()).length() / 2
  if (!(radius > 0) || !Number.isFinite(radius)) throw Error('模型尺度无效，无法设置证据相机裁剪面')
  let minDepth = Infinity, maxDepth = -Infinity
  const point = new Vector3()
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
    const depth = -point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).z
    minDepth = Math.min(minDepth, depth)
    maxDepth = Math.max(maxDepth, depth)
  }
  if (![minDepth, maxDepth].every(Number.isFinite) || maxDepth <= 0) throw Error('模型不在证据相机前方，未生成空白证据')
  const previousNear = camera.near, previousFar = camera.far
  let near: number, strategy: EvidenceClipping['strategy'], surface: ReturnType<typeof nearestSurface> | undefined
  if (minDepth > radius * 1e-7) {
    strategy = 'bounds'; near = minDepth * .5
  } else {
    if (!root) throw Error('近距离证据相机需要真实网格计算安全裁剪面；未生成低精度证据图')
    surface = nearestSurface(camera, root)
    if (!Number.isFinite(surface.distance) || surface.distance <= radius * 1e-10 || !(surface.frustumMinCosine > 0)) throw Error('证据相机贴近或接触模型表面，无法安全拍照；未生成可能带渲染伪影的证据图')
    strategy = 'surface-distance'
    near = surface.distance * surface.frustumMinCosine * .25
  }
  camera.near = near
  // Retain room for the studio contact-shadow plane.
  camera.far = Math.max(maxDepth + radius * 8, camera.near * 2)
  camera.updateProjectionMatrix()
  return { version: evidenceClippingVersion, strategy, previousNear, previousFar, near: camera.near, far: camera.far, minDepth, maxDepth,
    ...(surface ? { surfaceDistance: surface.distance, frustumMinCosine: surface.frustumMinCosine, trianglesChecked: surface.trianglesChecked } : {}) }
}
