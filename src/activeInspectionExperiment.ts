import { ACESFilmicToneMapping, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, PerspectiveCamera, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from 'three'
import { loadModelAsset } from './modelAssetLoader'
import { disposeObjectResources } from './modelEvidenceRenderer'
import { applyMaterialRenderPolicy } from './diffuseMaterial'
import { createInspectionChannels } from './inspectionChannels'
import { restoreInspectionCamera, saveInspectionCamera } from './inspectionCamera'
import type { InspectionCamera } from './issueEvidence'

export async function createActiveInspectionExperiment(url: string) {
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(900, 900)
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  const scene = new Scene()
  scene.background = new Color('#30383d')
  scene.add(new HemisphereLight(0xffffff, 0x606060, 2))
  const light = new DirectionalLight(0xffffff, 2.3)
  scene.add(light)
  let root: Group | undefined
  let channels: ReturnType<typeof createInspectionChannels> | undefined
  try {
    const asset = await loadModelAsset(url)
    root = new Group()
    root.add(asset)
    const bounds = new Box3().setFromObject(asset)
    const height = bounds.getSize(new Vector3()).y
    if (!(height > 0)) throw new Error('Empty model bounds')
    asset.position.sub(bounds.getCenter(new Vector3()))
    root.scale.setScalar(2 / height)
    scene.add(root)
    root.updateMatrixWorld(true)
    root.traverse((object) => {
      if (object instanceof Mesh) for (const material of Array.isArray(object.material) ? object.material : [object.material]) applyMaterialRenderPolicy(material)
    })
    channels = createInspectionChannels(root)
    const frames = new Map<string, { camera: InspectionCamera; target: number[] }>()
    let sequence = 0
    const capture = (camera: PerspectiveCamera, target: Vector3, compare: boolean) => {
      light.position.copy(camera.position).add(new Vector3(-1, 2, 1))
      camera.updateMatrixWorld(true)
      const id = `frame-${sequence++}`
      const saved = saveInspectionCamera(camera)
      frames.set(id, { camera: saved, target: target.toArray() })
      renderer.render(scene, camera)
      const images = compare ? channels!.capture(scene, camera, renderer) : { detail: renderer.domElement.toDataURL('image/jpeg', .96) }
      return { id, camera: saved, target: target.toArray(), images }
    }
    const overview = Array.from({ length: 6 }, (_, index) => {
      const camera = new PerspectiveCamera(32, 1, .001, 100)
      const yaw = index * Math.PI / 3
      camera.position.set(Math.sin(yaw) * 4.2, .366, Math.cos(yaw) * 4.2)
      camera.lookAt(0, 0, 0)
      return capture(camera, new Vector3(), false)
    })
    return {
      overview,
      act(action: { source: string; focus: number[]; yaw: number; pitch: number; zoom: number; compare: boolean }) {
        const frame = frames.get(action.source)
        if (!frame) throw new Error('Unknown source frame')
        if (![action.yaw, action.pitch, action.zoom, ...action.focus].every(Number.isFinite) || Math.abs(action.yaw) > 75 || Math.abs(action.pitch) > 60 || action.zoom < .12 || action.zoom > 2 || ![0, 2].includes(action.focus.length) || action.focus.some((value) => value < 0 || value > 1)) throw new Error('Invalid camera action')
        const previous = restoreInspectionCamera(frame.camera)
        const target = new Vector3().fromArray(frame.target)
        if (action.focus.length) {
          const raycaster = new Raycaster()
          raycaster.setFromCamera(new Vector2(action.focus[0] * 2 - 1, 1 - action.focus[1] * 2), previous)
          const hit = raycaster.intersectObject(root!, true)[0]
          if (!hit) throw new Error('Selected pixel missed the model; choose a visible surface')
          target.copy(hit.point)
        }
        const outward = previous.position.clone().sub(target)
        const distance = outward.length() * action.zoom
        const yaw = Math.atan2(outward.x, outward.z) + action.yaw * Math.PI / 180
        const pitch = Math.max(-85, Math.min(85, Math.asin(outward.y / outward.length()) * 180 / Math.PI + action.pitch)) * Math.PI / 180
        const camera = new PerspectiveCamera(32, 1, .001, 100)
        camera.position.copy(target).add(new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance))
        camera.lookAt(target)
        camera.updateMatrixWorld(true)
        const probe = new Raycaster(camera.position, target.clone().sub(camera.position).normalize(), 0, .01)
        if (probe.intersectObject(root!, true).length) throw new Error('Camera too close to a surface; pull back')
        return capture(camera, target, action.compare)
      },
      dispose() { channels!.dispose(); disposeObjectResources(root!); renderer.dispose(); renderer.forceContextLoss() },
    }
  } catch (error) {
    channels?.dispose()
    if (root) disposeObjectResources(root)
    renderer.dispose()
    renderer.forceContextLoss()
    throw error
  }
}
