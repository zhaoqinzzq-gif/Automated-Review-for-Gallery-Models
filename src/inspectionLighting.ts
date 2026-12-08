import { DirectionalLight, HemisphereLight, Light, Vector3 } from 'three'
import type { PerspectiveCamera, Scene } from 'three'

export function applyInspectionLighting(scene: Scene, camera: PerspectiveCamera, radius: number) {
  const existing: Array<{ light: Light; visible: boolean }> = []
  scene.traverse((object) => { if (object instanceof Light) { existing.push({ light: object, visible: object.visible }); object.visible = false } })
  const ambient = new HemisphereLight(0xffffff, 0x606060, 2)
  const key = new DirectionalLight(0xffffff, 2.3)
  key.position.copy(camera.position).add(new Vector3(-1, 2, 1).multiplyScalar(radius))
  scene.add(ambient, key)
  return () => { scene.remove(ambient, key); for (const item of existing) item.light.visible = item.visible; ambient.dispose(); key.dispose() }
}

