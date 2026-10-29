import fs from 'node:fs'
import path from 'node:path'
import { Box3, Matrix3, Texture, TextureLoader, Vector2, Vector3 } from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const inputPath = process.argv[2]
if (!inputPath) throw new Error('Usage: node scripts/inspect-model-data.mjs input.fbx|input.glb [report.json]')
const extension = path.extname(inputPath).toLowerCase()
if (!['.fbx', '.glb'].includes(extension)) throw new Error('Only FBX and GLB files are supported')
globalThis.window = { URL: globalThis.URL }
TextureLoader.prototype.load = function (url, onLoad) {
  const texture = new Texture()
  texture.userData.source = url.startsWith('blob:') ? 'embedded' : path.basename(url)
  onLoad?.(texture)
  return texture
}
const bytes = fs.readFileSync(inputPath)
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(() => ({
  name: 'DATA_ONLY_TEXTURES',
  loadTexture: async () => {
    const texture = new Texture()
    texture.userData.source = 'not-decoded'
    return texture
  },
}))
const root = extension === '.fbx' ? new FBXLoader().parse(buffer, `${path.dirname(inputPath)}/`) : (await gltfLoader.parseAsync(buffer, '')).scene
root.updateMatrixWorld(true)
const report = {
  file: path.basename(inputPath),
  scope: '静态 FBX/GLB 数据探测；不读取贴图像素、不判断语义错位、不参与评分。',
  welding: '仅合并同一网格中坐标完全相等的顶点，修正 UV/法线拆点；不跨网格焊接，不使用距离容差。',
  limitations: ['开放边可能是衣物口或设计薄片；非流形和 UV 畸变只是候选信号。', '几何封闭且 UV 数值正常也可能存在眼睛/嘴唇贴图错位。', '未进行自相交、隐藏面语义识别、动画姿态和贴图清晰度检测。', '候选仅保留每类遇到的前八个，并非严重度排序；UV 畸变在网格局部坐标中计算，未计入纹理宽高比。'],
  bones: [], meshes: [],
}
root.traverse((object) => {
  if (object.isBone) report.bones.push(object.name)
  if (!object.isMesh) return
  const geometry = object.geometry
  const positions = geometry.getAttribute('position')
  if (!positions) return
  const uv = geometry.getAttribute('uv')
  const index = geometry.index
  const triangleCount = Math.floor((index?.count ?? positions.count) / 3)
  const welded = new Map()
  const vertexIds = new Uint32Array(positions.count)
  for (let vertex = 0; vertex < positions.count; vertex += 1) {
    const key = `${positions.getX(vertex)},${positions.getY(vertex)},${positions.getZ(vertex)}`
    if (!welded.has(key)) welded.set(key, welded.size)
    vertexIds[vertex] = welded.get(key)
  }
  const bounds = new Box3().setFromBufferAttribute(positions)
  const scale = bounds.getSize(new Vector3()).length()
  const areaTolerance = Math.max(scale * scale * 1e-12, Number.EPSILON)
  const edges = new Map()
  const candidates = []
  const stats = { degenerateTriangles: 0, collapsedUvTriangles: 0, uvAnisotropyOver20: 0, openEdges: 0, nonManifoldEdges: 0, inconsistentWindingEdges: 0 }
  const points = [new Vector3(), new Vector3(), new Vector3()]
  const coordinates = [new Vector2(), new Vector2(), new Vector2()]
  const directionOne = new Vector3()
  const directionTwo = new Vector3()
  const normal = new Vector3()
  function candidate(kind, triangle, vertexIndices, magnitude) {
    if (candidates.filter((item) => item.kind === kind).length >= 8) return
    const faceNormal = new Vector3().crossVectors(points[1].clone().sub(points[0]), points[2].clone().sub(points[0])).normalize().applyNormalMatrix(new Matrix3().getNormalMatrix(object.matrixWorld))
    candidates.push({ kind, triangle, vertexIndices, magnitude, position: points[0].clone().add(points[1]).add(points[2]).multiplyScalar(1 / 3).applyMatrix4(object.matrixWorld).toArray(), normal: faceNormal.toArray(), uv: uv ? vertexIndices.map((vertex) => [uv.getX(vertex), uv.getY(vertex)]) : null })
  }
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const vertices = [0, 1, 2].map((offset) => index ? index.getX(triangle * 3 + offset) : triangle * 3 + offset)
    for (let offset = 0; offset < 3; offset += 1) points[offset].fromBufferAttribute(positions, vertices[offset])
    directionOne.subVectors(points[1], points[0])
    directionTwo.subVectors(points[2], points[0])
    const twiceArea = normal.crossVectors(directionOne, directionTwo).length()
    if (!Number.isFinite(twiceArea) || twiceArea <= areaTolerance) {
      stats.degenerateTriangles += 1
      candidate('degenerate_triangle', triangle, vertices, twiceArea)
      continue
    }
    for (let edgeIndex = 0; edgeIndex < 3; edgeIndex += 1) {
      const start = vertexIds[vertices[edgeIndex]]
      const end = vertexIds[vertices[(edgeIndex + 1) % 3]]
      const key = start < end ? `${start}:${end}` : `${end}:${start}`
      const edge = edges.get(key) ?? { count: 0, winding: 0, triangle, vertexIndices: vertices }
      edge.count += 1
      edge.winding += start < end ? 1 : -1
      edges.set(key, edge)
    }
    if (!uv) continue
    for (let offset = 0; offset < 3; offset += 1) coordinates[offset].fromBufferAttribute(uv, vertices[offset])
    const uvOne = coordinates[1].clone().sub(coordinates[0])
    const uvTwo = coordinates[2].clone().sub(coordinates[0])
    const uvArea = Math.abs(uvOne.cross(uvTwo))
    if (uvArea <= 1e-12) {
      stats.collapsedUvTriangles += 1
      candidate('collapsed_uv', triangle, vertices, uvArea)
      continue
    }
    const edgeLength = directionOne.length()
    const projection = directionOne.dot(directionTwo) / edgeLength
    const altitude = twiceArea / edgeLength
    const columnOne = uvOne.clone().multiplyScalar(1 / edgeLength)
    const columnTwo = uvTwo.clone().sub(uvOne.clone().multiplyScalar(projection / edgeLength)).multiplyScalar(1 / altitude)
    const diagonalOne = columnOne.lengthSq()
    const diagonalTwo = columnTwo.lengthSq()
    const offDiagonal = columnOne.dot(columnTwo)
    const trace = diagonalOne + diagonalTwo
    const discriminant = Math.sqrt(Math.max(0, (diagonalOne - diagonalTwo) ** 2 + 4 * offDiagonal ** 2))
    const minimum = (trace - discriminant) / 2
    const ratio = minimum > 0 ? Math.sqrt((trace + discriminant) / 2 / minimum) : Infinity
    if (ratio > 20) {
      stats.uvAnisotropyOver20 += 1
      candidate('uv_anisotropy', triangle, vertices, Number.isFinite(ratio) ? ratio : 'singular')
    }
  }
  for (const edge of edges.values()) {
    let kind
    if (edge.count === 1) { stats.openEdges += 1; kind = 'open_edge' }
    if (edge.count > 2) { stats.nonManifoldEdges += 1; kind = 'non_manifold_edge' }
    if (edge.count === 2 && edge.winding !== 0) { stats.inconsistentWindingEdges += 1; kind = 'inconsistent_winding' }
    if (kind) {
      edge.vertexIndices.forEach((vertex, offset) => points[offset].fromBufferAttribute(positions, vertex))
      candidate(kind, edge.triangle, edge.vertexIndices, edge.count)
    }
  }
  const materials = (Array.isArray(object.material) ? object.material : [object.material]).map((material) => ({ name: material.name, textureSlots: Object.keys(material).filter((key) => material[key]?.isTexture) }))
  report.meshes.push({ name: object.name, vertices: positions.count, exactPositionVertices: welded.size, triangles: triangleCount, hasUv: !!uv, skinned: !!object.isSkinnedMesh, materials, stats, candidates })
})
const serialized = JSON.stringify(report, null, 2)
if (process.argv[3]) fs.writeFileSync(process.argv[3], `${serialized}\n`)
console.log(JSON.stringify({ ...report, meshes: report.meshes.map(({ candidates, ...mesh }) => ({ ...mesh, savedCandidateCount: candidates.length })) }, null, 2))
