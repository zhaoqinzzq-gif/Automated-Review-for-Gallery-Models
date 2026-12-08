import { canvasJpeg } from './evidenceCanvas'
import { Box3, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoToneMapping } from 'three'
import type { Color, Material, Object3D, PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three'
import { applyMaterialRenderPolicy, disableMaterialHighlights } from './diffuseMaterial'
import { saveInspectionCamera } from './inspectionCamera'
import { fitEvidenceClipping } from './evidenceCameraClipping'

type SurfaceMaterial = Material & { map?: Texture | null; normalMap?: Texture | null; bumpMap?: Texture | null; displacementMap?: Texture | null; color?: Color; emissive?: Color; emissiveMap?: Texture | null; alphaMap?: Texture | null; vertexColors?: boolean }

export function createInspectionChannels(root: Object3D) {
  const resources: Array<{ mesh: Mesh; original: Material | Material[]; baseColor: Material[]; withoutNormal: Material[]; normalOnly: Material[]; geometry: Material[] }> = []
  const allocated = new Set<Material>()
  let hasNormal = false
  let transparency = false
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return
    const original = object.material
    const materials = (Array.isArray(original) ? original : [original]) as SurfaceMaterial[]
    const baseColor = materials.map((material) => {
      transparency ||= material.transparent || material.alphaTest > 0 || !!material.alphaMap
      const copy = new MeshBasicMaterial({ map: material.map ?? null, alphaMap: material.alphaMap ?? null, transparent: material.transparent, opacity: material.opacity, alphaTest: material.alphaTest, vertexColors: material.vertexColors, side: material.side })
      if (material.color) copy.color.copy(material.color)
      allocated.add(copy)
      return copy
    })
    const withoutNormal = materials.map((material) => {
      const copy = material.clone() as SurfaceMaterial
      if (copy.normalMap || copy.bumpMap) hasNormal = true
      if ('normalMap' in copy) copy.normalMap = null
      if ('bumpMap' in copy) copy.bumpMap = null
      allocated.add(copy)
      return applyMaterialRenderPolicy(copy)
    })
    const normalOnly = materials.map((material) => {
      const copy = new MeshStandardMaterial({ color: '#b9bec5', roughness: 1, metalness: 0, normalMap: material.normalMap ?? null, bumpMap: material.bumpMap ?? null, side: material.side, alphaMap: material.alphaMap ?? null, alphaTest: material.alphaTest, transparent: material.transparent, opacity: material.opacity })
      for (const key of ['normalScale', 'normalMapType', 'bumpScale', 'displacementMap', 'displacementScale', 'displacementBias'] as const) {
        if (key in material) Object.assign(copy, { [key]: (material as unknown as Record<string, unknown>)[key] })
      }
      allocated.add(copy)
      return disableMaterialHighlights(copy)
    })
    const geometry = normalOnly.map((material) => {
      const copy = material.clone() as MeshStandardMaterial
      copy.normalMap = null
      copy.bumpMap = null
      allocated.add(copy)
      return disableMaterialHighlights(copy)
    })
    resources.push({ mesh: object, original, baseColor, withoutNormal, normalOnly, geometry })
  })
  function restore() { for (const resource of resources) resource.mesh.material = resource.original }
  return {
    display(channel: 'detail' | 'baseColor' | 'geometry' | 'normalOnly' | 'withoutNormal', scene: Scene, renderer: WebGLRenderer) {
      scene.overrideMaterial = null
      if (channel === 'detail') restore()
      else for (const resource of resources) resource.mesh.material = Array.isArray(resource.original) ? resource[channel] : resource[channel][0]
      if (channel === 'baseColor') renderer.toneMapping = NoToneMapping
    },
    capture(scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer) {
      const cameraClipping = fitEvidenceClipping(camera, new Box3().setFromObject(root), root)
      const toneMapping = renderer.toneMapping
      const override = scene.overrideMaterial
      const snapshot = () => {
        renderer.render(scene, camera)
        if (renderer.getContext().isContextLost()) throw new Error('局部通道渲染上下文丢失')
        return renderer.domElement.toDataURL('image/jpeg', 0.94)
      }
      const setChannel = (channel: 'baseColor' | 'withoutNormal' | 'normalOnly' | 'geometry') => {
        scene.overrideMaterial = null
        for (const resource of resources) resource.mesh.material = Array.isArray(resource.original) ? resource[channel] : resource[channel][0]
      }
      try {
        restore()
        scene.overrideMaterial = null
        const detail = snapshot()
        setChannel('baseColor')
        renderer.toneMapping = NoToneMapping
        const baseColor = snapshot()
        renderer.toneMapping = toneMapping
        setChannel('geometry')
        const geometry = snapshot()
        let withoutNormal: string | undefined
        let normalOnly: string | undefined
        if (hasNormal) {
          setChannel('withoutNormal')
          withoutNormal = snapshot()
          setChannel('normalOnly')
          normalOnly = snapshot()
        }
        return { detail, baseColor, geometry, normalOnly, withoutNormal, cameraClipping, camera: saveInspectionCamera(camera), width: renderer.domElement.width, height: renderer.domElement.height, note: `同机位材质、无光照颜色、灰模${hasNormal ? '、关闭法线、灰色法线' : ''}对照。灰模与灰色法线使用相同中性材质，排除颜色、自发光、AO及高光干扰。${transparency ? '含透明材质：灰色通道保留独立透明贴图，但颜色图自带透明可能不同。' : ''}` }
      } finally { restore(); renderer.toneMapping = toneMapping; scene.overrideMaterial = override }
    },
    async captureAsync(scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer) {
      const cameraClipping = fitEvidenceClipping(camera, new Box3().setFromObject(root), root)
      const toneMapping = renderer.toneMapping
      const override = scene.overrideMaterial
      const snapshot = () => {
        renderer.render(scene, camera)
        if (renderer.getContext().isContextLost()) throw new Error('局部通道渲染上下文丢失')
        return canvasJpeg(renderer.domElement, 0.94)
      }
      const setChannel = (channel: 'baseColor' | 'withoutNormal' | 'normalOnly' | 'geometry') => {
        scene.overrideMaterial = null
        for (const resource of resources) resource.mesh.material = Array.isArray(resource.original) ? resource[channel] : resource[channel][0]
      }
      try {
        restore()
        scene.overrideMaterial = null
        const detail = await snapshot()
        setChannel('baseColor')
        renderer.toneMapping = NoToneMapping
        const baseColor = await snapshot()
        renderer.toneMapping = toneMapping
        setChannel('geometry')
        const geometry = await snapshot()
        let withoutNormal: string | undefined
        let normalOnly: string | undefined
        if (hasNormal) {
          setChannel('withoutNormal')
          withoutNormal = await snapshot()
          setChannel('normalOnly')
          normalOnly = await snapshot()
        }
        return { detail, baseColor, geometry, normalOnly, withoutNormal, cameraClipping, camera: saveInspectionCamera(camera), width: renderer.domElement.width, height: renderer.domElement.height, note: `同机位材质、无光照颜色、灰模${hasNormal ? '、关闭法线、灰色法线' : ''}对照。灰模与灰色法线使用相同中性材质，排除颜色、自发光、AO及高光干扰。${transparency ? '含透明材质：灰色通道保留独立透明贴图，但颜色图自带透明可能不同。' : ''}` }
      } finally { restore(); renderer.toneMapping = toneMapping; scene.overrideMaterial = override }
    },
    dispose() { restore(); for (const material of allocated) material.dispose() },
  }
}
