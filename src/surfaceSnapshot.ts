import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three'

/** Freeze deformed positions for raycasts only; never edit the asset or its skeleton. */
export function surfaceSnapshot(mesh: Mesh): BufferGeometry {
  mesh.updateWorldMatrix(true, false)
  if ('isSkinnedMesh' in mesh && mesh.isSkinnedMesh && 'skeleton' in mesh) (mesh as import('three').SkinnedMesh).skeleton.update()
  const position = mesh.geometry.getAttribute('position')
  if (!position) throw new Error('网格缺少顶点位置')
  const points = new Float32Array(position.count * 3)
  const point = new Vector3()
  for (let i = 0; i < position.count; i += 1) {
    mesh.getVertexPosition(i, point)
    if (![point.x,point.y,point.z].every(Number.isFinite)) throw new Error('当前姿态顶点含无效坐标')
    point.toArray(points, i * 3)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(points, 3))
  if (mesh.geometry.index) geometry.setIndex(mesh.geometry.index.clone())
  const uv=mesh.geometry.getAttribute('uv'); if(uv)geometry.setAttribute('uv',uv.clone())
  return geometry
}
