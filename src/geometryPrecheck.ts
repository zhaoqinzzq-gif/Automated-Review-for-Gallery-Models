import { Box3, Mesh, PerspectiveCamera, Sphere, Vector3 } from 'three'
import type { Object3D } from 'three'
import { surfaceSnapshot } from './surfaceSnapshot.ts'

export const geometryPrecheckVersion = '2026-10-21-topology-boundaries-v1'
export type GeometryCandidate = {
  id: string
  kind: 'large_opening'
  view: 'front' | 'back' | 'hero' | 'left' | 'right'
  bounds: { x: number; y: number; width: number; height: number }
  // Old saved reports retain these projection metrics; new candidates never use them.
  normalizedImageArea?: number
  shareOfFilledSilhouette?: number
  anchors: Array<{ screen: [number, number]; point: [number, number, number]; mesh: string }>
  reason: string
  source?: 'topology_boundary'
  coordinateSpace?: 'centered_world'
  meshId?: string
  center?: [number, number, number]
  normal?: [number, number, number]
  radius?: number
  boundaryPoints?: number[][]
  metrics?: { perimeter: number; diameter: number; estimatedArea: number; diameterRatio: number; areaRatio: number; planarDeviation: number; vertexCount: number }
}
export type GeometryPrecheck = {
  version?: string
  method?: 'topology_boundary'
  status: 'ready' | 'partial' | 'unavailable'
  triangleCount: number
  meshCount: number
  skinnedMeshCount: number
  profile: 'low_poly' | 'standard' | 'unknown'
  candidates: GeometryCandidate[]
  boundaryStats: { openEdges: number; nonManifoldEdges: number; components: number; skippedLargeMeshes: boolean }
  checkedViews: string[]
  reason?: string
  truncated?: boolean
  detectedCandidateCount?: number
  ignoredSmallBoundaries?: number
  ignoredSheetRims?: number
  limitations?: string[]
}

const maxTriangles = 2_100_000
const maxMilliseconds = 4500
const maxCandidates = 2
const maxVerticesPerMesh = 1_200_000
const vector = (v: number[]) => new Vector3(v[0], v[1], v[2])
function triangleCountOf(mesh: Mesh) {
  const total = mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0
  const range = mesh.geometry.drawRange
  return Math.floor(Math.max(0, Math.min(total - range.start, range.count)) / 3) * ('isInstancedMesh' in mesh ? (mesh as import('three').InstancedMesh).count : 1)
}

/** Projection here only supplies a legacy crop fallback AFTER a topological hole is found. */
function fallbackLocation(points: Vector3[], center: Vector3, sphere: Sphere) {
  const distance = Math.max(sphere.radius / Math.sin(16 * Math.PI / 180) * 1.12, .1)
  const choices = [
    ['front', new Vector3(0, 0, 1)], ['back', new Vector3(0, 0, -1)],
    ['left', new Vector3(-1, 0, 0)], ['right', new Vector3(1, 0, 0)], ['hero', new Vector3(.52, .22, 1).normalize()],
  ] as const
  const direction = center.clone().normalize()
  const [view, outward] = [...choices].sort((a, b) => b[1].dot(direction) - a[1].dot(direction))[0]
  const camera = new PerspectiveCamera(32, 720 / 460, .001, Math.max(100, distance * 100))
  camera.position.copy(outward).multiplyScalar(distance).add(new Vector3(0, sphere.radius * .05, 0))
  camera.lookAt(0, sphere.radius * .05, 0); camera.updateMatrixWorld(true)
  const projected = points.map(p => p.clone().project(camera)).map(p => [Math.max(0, Math.min(1, (p.x + 1) / 2)), Math.max(0, Math.min(1, (1 - p.y) / 2))] as [number, number])
  const minX = Math.min(...projected.map(p => p[0])), minY = Math.min(...projected.map(p => p[1]))
  return { view, bounds: { x: minX, y: minY, width: Math.max(.01, Math.min(1 - minX, Math.max(...projected.map(p => p[0])) - minX)), height: Math.max(.01, Math.min(1 - minY, Math.max(...projected.map(p => p[1])) - minY)) }, projected }
}

/** Actual one-face edges/loops, never empty silhouette cells; never edits source geometry. */
export function runGeometryPrecheck(model: Object3D): GeometryPrecheck {
  model.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  model.traverseVisible(o => { if (o instanceof Mesh) meshes.push(o) })
  const triangleCount = meshes.reduce((n, m) => n + triangleCountOf(m), 0)
  const box = new Box3().setFromObject(model), origin = box.getCenter(new Vector3())
  const diagonal = box.getSize(new Vector3()).length()
  const sphere = box.getBoundingSphere(new Sphere()); sphere.center.set(0, 0, 0)
  const result: GeometryPrecheck = {
    version: geometryPrecheckVersion, method: 'topology_boundary', status: 'ready', triangleCount, meshCount: meshes.length,
    skinnedMeshCount: meshes.filter(m => 'isSkinnedMesh' in m && m.isSkinnedMesh).length,
    profile: triangleCount > 0 ? triangleCount < 80000 ? 'low_poly' : 'standard' : 'unknown', candidates: [],
    boundaryStats: { openEdges: 0, nonManifoldEdges: 0, components: 0, skippedLargeMeshes: false }, checkedViews: [],
    detectedCandidateCount: 0, ignoredSmallBoundaries: 0, ignoredSheetRims: 0, limitations: [], truncated: false,
  }
  if (!meshes.length || !(diagonal > 0)) return { ...result, status: 'unavailable', reason: '无有效网格；本轮不创建开口专项任务。' }
  const started = performance.now()
  const expired = () => performance.now() - started > maxMilliseconds
  const tolerance = Math.max(diagonal * 1e-7, 1e-10)
  let processed = 0
  const candidates: GeometryCandidate[] = []
  for (const [meshIndex, mesh] of meshes.entries()) {
    const count = triangleCountOf(mesh)
    if (processed + count > maxTriangles || (mesh.geometry.getAttribute('position')?.count ?? 0) > maxVerticesPerMesh || expired() || 'isInstancedMesh' in mesh || mesh.geometry.drawRange.start !== 0 || Number.isFinite(mesh.geometry.drawRange.count)) {
      result.status = 'partial'; result.boundaryStats.skippedLargeMeshes = true
      result.limitations!.push(`网格 ${meshIndex} 超出本地分析预算或使用实例/局部绘制；未宣称该网格已排除孔洞。`)
      continue
    }
    processed += count
    const snapshot = surfaceSnapshot(mesh)
    try {
      const pos = snapshot.getAttribute('position'), index = snapshot.index
      const canonical = new Uint32Array(pos.count), positions: Vector3[] = []
      const weld = new Map<string, number>()
      for (let i = 0; i < pos.count; i++) {
        if ((i & 8191) === 0 && expired()) throw Error('本地顶点分析时间预算到达')
        const p = new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(origin)
        const key = [p.x, p.y, p.z].map(v => Math.round(v / tolerance)).join(':')
        let id = weld.get(key)
        if (id === undefined || positions[id].distanceTo(p) > tolerance) { id = positions.length; positions.push(p); weld.set(key, id) }
        canonical[i] = id
      }
      const base = positions.length
      if (!base || base * base > Number.MAX_SAFE_INTEGER) throw Error('顶点数量超出边索引精度')
      const parents = Uint32Array.from({ length: base }, (_, i) => i)
      const root = (v: number): number => { let r = v; while (parents[r] !== r) r = parents[r]; while (parents[v] !== v) { const next = parents[v]; parents[v] = r; v = next } return r }
      const join = (a: number, b: number) => { const ra = root(a), rb = root(b); if (ra !== rb) parents[rb] = ra }
      const edges = new Float64Array(count * 3)
      let edgeCount = 0
      for (let t = 0; t < count; t++) {
        if ((t & 8191) === 0 && expired()) throw Error('本地边连接分析时间预算到达')
        const ids = [0, 1, 2].map(o => canonical[index ? index.getX(t * 3 + o) : t * 3 + o])
        if (new Set(ids).size < 3) continue
        join(ids[0], ids[1]); join(ids[1], ids[2])
        for (let e = 0; e < 3; e++) { const a = ids[e], b = ids[(e + 1) % 3]; edges[edgeCount++] = Math.min(a, b) * base + Math.max(a, b) }
      }
      const sorted = edges.subarray(0, edgeCount).sort()
      const adjacency = new Map<number, number[]>()
      for (let i = 0; i < sorted.length;) {
        if ((i & 8191) === 0 && expired()) throw Error('本地开放边界分析时间预算到达')
        let j = i + 1; while (j < sorted.length && sorted[j] === sorted[i]) j++
        if (j - i === 1) {
          const a = Math.floor(sorted[i] / base), b = sorted[i] % base
          result.boundaryStats.openEdges++
          adjacency.set(a, [...(adjacency.get(a) ?? []), b]); adjacency.set(b, [...(adjacency.get(b) ?? []), a])
        } else if (j - i > 2) result.boundaryStats.nonManifoldEdges++
        i = j
      }
      const componentBoxes = new Map<number, Box3>()
      for (let i = 0; i < base; i++) { if ((i & 8191) === 0 && expired()) throw Error('本地组件分析时间预算到达'); const r = root(i); if (!componentBoxes.has(r)) componentBoxes.set(r, new Box3()); componentBoxes.get(r)!.expandByPoint(positions[i]) }
      const visited = new Set<number>()
      const loops: Array<{ ids: number[]; component: number }> = []
      for (const start of adjacency.keys()) {
        if (expired()) throw Error('本地边界分组时间预算到达')
        if (visited.has(start)) continue
        const connected = [start]; visited.add(start)
        for (let q = 0; q < connected.length; q++) for (const n of adjacency.get(connected[q]) ?? []) if (!visited.has(n)) { visited.add(n); connected.push(n) }
        result.boundaryStats.components++
        if (connected.some(v => adjacency.get(v)?.length !== 2)) { if (result.limitations!.length < 12) result.limitations!.push(`网格 ${meshIndex} 有分叉开放边界，只记连接异常，不强行拼成孔洞。`); continue }
        const ids = [start]; let previous = -1, current = start
        do { const next = adjacency.get(current)!.find(n => n !== previous)!; previous = current; current = next; if (current !== start) ids.push(current) } while (current !== start && ids.length <= connected.length)
        if (current === start && ids.length >= 3) loops.push({ ids, component: root(start) })
      }
      const loopData = loops.map(loop => {
        const points = loop.ids.map(i => positions[i]), center = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length)
        const areaVector = new Vector3(); let perimeter = 0
        for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; perimeter += a.distanceTo(b); areaVector.add(new Vector3().crossVectors(a.clone().sub(center), b.clone().sub(center))) }
        const area = areaVector.length() / 2, normal = areaVector.clone().normalize()
        const span = new Box3().setFromPoints(points).getSize(new Vector3()).length()
        const deviation = points.reduce((max,p) => Math.max(max,Math.abs(p.clone().sub(center).dot(normal))),0) / Math.max(span, 1e-10)
        return { ...loop, points, center, perimeter, area, normal, span, deviation }
      })
      const planeByComponent = new Map<number, typeof loopData[number]>()
      const deviationByComponent = new Map<number, number>()
      const largestLoop = new Map<number, number>()
      for (const loop of loopData) {
        if (!planeByComponent.has(loop.component)) planeByComponent.set(loop.component, loop)
        largestLoop.set(loop.component, Math.max(largestLoop.get(loop.component) ?? 0, loop.area))
      }
      for (let i = 0; i < positions.length; i++) {
        if ((i & 8191) === 0 && expired()) throw Error('本地面片分析时间预算到达')
        const component = root(i), loop = planeByComponent.get(component)
        if (loop) deviationByComponent.set(component, Math.max(deviationByComponent.get(component) ?? 0, Math.abs(positions[i].clone().sub(loop.center).dot(loop.normal))))
      }
      const planarComponents = new Map<number, boolean>()
      for (const [component, loop] of planeByComponent) {
        const componentSpan = componentBoxes.get(component)!.getSize(new Vector3()).length()
        planarComponents.set(component, loop.area > 0 && (deviationByComponent.get(component) ?? 0) / Math.max(componentSpan, 1e-10) < .002)
      }
      for (const [loopIndex, loop] of loopData.entries()) {
        const relativeSpan = loop.span / diagonal, relativeArea = loop.area / (diagonal * diagonal)
        if (relativeSpan < .025 || relativeArea < .00035 || loop.area / Math.max(loop.perimeter * loop.perimeter, 1e-12) < .008) { result.ignoredSmallBoundaries!++; continue }
        // Only a demonstrably planar component's exterior rim is suppressed. No broad
        // "fake thickness" exemption that could hide a missing cap on a volumetric shell.
        if (planarComponents.get(loop.component) && loop.area === largestLoop.get(loop.component)) { result.ignoredSheetRims!++; continue }
        const samples = Array.from({ length: Math.min(24, loop.points.length) }, (_, i) => loop.points[Math.floor(i * loop.points.length / Math.min(24, loop.points.length))])
        const fallback = fallbackLocation(samples, loop.center, sphere)
        candidates.push({ id: `boundary-${meshIndex}-${loopIndex}`, kind: 'large_opening', source: 'topology_boundary', coordinateSpace: 'centered_world', meshId: `${meshIndex}:${mesh.name}`, view: fallback.view, bounds: fallback.bounds,
          center: loop.center.toArray(), normal: loop.normal.toArray(), radius: loop.points.reduce((max,p)=>Math.max(max,p.distanceTo(loop.center)),0), boundaryPoints: samples.map(p => p.toArray()),
          anchors: samples.map((point, i) => ({ point: point.toArray(), screen: fallback.projected[i], mesh: mesh.name })),
          metrics: { perimeter: loop.perimeter, diameter: loop.span, estimatedArea: loop.area, diameterRatio: relativeSpan, areaRatio: relativeArea, planarDeviation: loop.deviation, vertexCount: loop.ids.length },
          reason: '模型数据中只有一个相邻面的边组成较大开放边界；坐标用于定位，不预判设计或破损。薄壳开背可正常，按已见外观判断。',
        })
      }
    } catch (error) { result.status = 'partial'; result.limitations!.push(`${meshIndex}：${error instanceof Error ? error.message : '网格分析中止'}`) }
    finally { snapshot.dispose() }
  }
  // One loop is one spatial candidate; opposite views never create duplicate tasks.
  candidates.sort((a, b) => (b.metrics?.areaRatio ?? 0) - (a.metrics?.areaRatio ?? 0))
  const unique: GeometryCandidate[] = []
  for (const c of candidates) if (!unique.some(u => vector(u.center!).distanceTo(vector(c.center!)) < Math.min(u.radius!, c.radius!) * .03 && Math.abs(u.radius! - c.radius!) < Math.max(u.radius!, c.radius!) * .03 && Math.abs(vector(u.normal!).dot(vector(c.normal!))) > .95 && c.boundaryPoints!.every(p => u.boundaryPoints!.some(q => vector(p).distanceTo(vector(q)) < Math.min(c.radius!, u.radius!) * .06)))) unique.push(c)
  result.detectedCandidateCount = unique.length
  result.candidates = unique.slice(0, maxCandidates)
  result.truncated = unique.length > maxCandidates
  result.reason = `本地拓扑筛查：较大开放边界 ${unique.length} 处，最多选 ${maxCandidates} 处定位；忽略小边界 ${result.ignoredSmallBoundaries} 处、平面片外缘 ${result.ignoredSheetRims} 处。未选区域不作为质量扣分。`
  return result
}
