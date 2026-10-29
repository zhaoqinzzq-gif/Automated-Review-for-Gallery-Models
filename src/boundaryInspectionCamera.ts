import { PerspectiveCamera, Ray, Vector3 } from 'three'
import type { GeometryCandidate } from './geometryPrecheck'
import type { SurfaceIndex } from './localViewPlanner'

/** Rim coordinates determine the camera; no semantic ray aimed into an empty hole. */
export function boundaryInspectionCamera(index: SurfaceIndex, candidate: GeometryCandidate, modelRadius: number) {
  const points = (candidate.boundaryPoints ?? candidate.anchors.map(a => a.point)).map(p => new Vector3(...p as [number, number, number]))
  if (!points.length || !candidate.center || !candidate.radius) return null
  const center = new Vector3(...candidate.center), radius = candidate.radius
  const normal = new Vector3(...(candidate.normal ?? [0, 0, 1])).normalize()
  const axes = [normal, normal.clone().negate(), new Vector3(1,0,0), new Vector3(-1,0,0), new Vector3(0,1,0), new Vector3(0,-1,0), new Vector3(0,0,1), new Vector3(0,0,-1), new Vector3(1,1,1).normalize(), new Vector3(-1,1,1).normalize(), new Vector3(1,1,-1).normalize(), new Vector3(-1,1,-1).normalize()]
  const distance = Math.max(modelRadius * 2.2, radius * 4, .001)
  let best: { camera: PerspectiveCamera; visibleFraction: number; score: number } | undefined
  for (const dir of axes) {
    if (dir.lengthSq() < .5) continue
    const camera = new PerspectiveCamera(Math.max(1, Math.min(55, 2 * Math.atan(radius * 1.3 / distance) * 180 / Math.PI)), 1, Math.max(distance * .0001, 1e-7), distance * 10)
    camera.position.copy(center).addScaledVector(dir, distance)
    camera.up.copy(Math.abs(dir.y) > .95 ? new Vector3(0,0,1) : new Vector3(0,1,0)); camera.lookAt(center); camera.updateMatrixWorld(true)
    let visible = 0
    for (const p of points) {
      const ray = new Ray(camera.position, p.clone().sub(camera.position).normalize()), hit = index.firstHit(ray)
      if (hit && hit.point.distanceTo(p) < Math.max(radius * .035, 1e-6)) visible++
    }
    const visibleFraction = visible / points.length
    const score = visibleFraction + .08 * Math.abs(dir.dot(normal))
    if (!best || score > best.score) best = { camera, visibleFraction, score }
  }
  return best ? { ...best, candidateCount: axes.length } : null
}
