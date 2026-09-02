import { ACESFilmicToneMapping, AmbientLight, Box3, CanvasTexture, DirectionalLight, DoubleSide, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, Sphere, SpotLight, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import type { Object3D } from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { evidenceViews } from './modelViews'
import type { ModelView } from './modelViews'
import type { GalleryVisualType } from './galleryEvaluation'
import { loadModelAsset } from './modelAssetLoader'

const previewSnapshotCache = new Map<string, Promise<Partial<Record<ModelView, string>>>>()
const previewCacheLimit = 24
let sharedRenderer: WebGLRenderer | null = null
type RenderTask<T> = { priority: 'high' | 'normal'; run: () => Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void }
const renderTasks: Array<RenderTask<unknown>> = []
let renderTaskRunning = false

export function loadModel(url: string, onProgress?: (progress: number) => void) {
  return loadModelAsset(url, onProgress)
}

export function disposeObjectResources(root: Object3D) {
  const geometries = new Set<object>()
  const materials = new Set<object>()
  const textures = new Set<object>()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    if (object.geometry && !geometries.has(object.geometry)) {
      geometries.add(object.geometry)
      object.geometry.dispose()
    }
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of objectMaterials) {
      if (!material || materials.has(material)) continue
      materials.add(material)
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && 'isTexture' in value && 'dispose' in value && typeof value.dispose === 'function' && !textures.has(value)) {
          textures.add(value)
          value.dispose()
        }
      }
      material.dispose()
    }
  })
}

function runNextRenderTask() {
  if (renderTaskRunning) return
  const task = renderTasks.shift()
  if (!task) return
  renderTaskRunning = true
  task.run().then(task.resolve, task.reject).finally(() => {
    renderTaskRunning = false
    runNextRenderTask()
  })
}

function scheduleRender<T>(task: () => Promise<T>, priority: 'high' | 'normal') {
  return new Promise<T>((resolve, reject) => {
    const queued = { priority, run: task, resolve, reject } as RenderTask<unknown>
    if (priority === 'high') {
      const firstNormal = renderTasks.findIndex((item) => item.priority === 'normal')
      if (firstNormal === -1) renderTasks.push(queued)
      else renderTasks.splice(firstNormal, 0, queued)
    } else {
      renderTasks.push(queued)
    }
    runNextRenderTask()
  })
}

export function cancelPendingPreviewRenders() {
  for (let index = renderTasks.length - 1; index >= 0; index -= 1) {
    const task = renderTasks[index]
    if (task.priority !== 'normal') continue
    renderTasks.splice(index, 1)
    task.reject(new Error('Preview render cancelled'))
  }
  previewSnapshotCache.clear()
}

function createTripoBackground(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(width * 0.5, height * 0.42, 0, width * 0.5, height * 0.5, Math.max(width, height) * 0.72)
  gradient.addColorStop(0, '#575A5D')
  gradient.addColorStop(0.42, '#2d3033')
  gradient.addColorStop(0.9, '#0E0E10')
  gradient.addColorStop(1, '#0E0E10')
  context.fillStyle = gradient
  context.fillRect(0, 0, width, height)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function setTripoBackground(scene: Scene, width: number, height: number) {
  const texture = createTripoBackground(width, height)
  scene.background = texture
  return texture
}

export function addStudioLights(scene: Scene) {
  scene.add(new AmbientLight(0xffffff, 0.62))
  scene.add(new HemisphereLight(0xf7fbff, 0x111214, 1.25))
  const keyLight = new SpotLight(0xffffff, 5.6, 0, Math.PI / 5.2, 0.78, 1)
  keyLight.position.set(-3.8, 5.8, 5.2)
  keyLight.target.position.set(0, 0.12, 0)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  keyLight.shadow.bias = -0.00005
  scene.add(keyLight, keyLight.target)
  const topLight = new DirectionalLight(0xffffff, 1.45)
  topLight.position.set(0.6, 5.2, 1.6)
  scene.add(topLight)
  const coolRim = new DirectionalLight(0x9db7ff, 2.35)
  coolRim.position.set(4.8, 3.1, -4.2)
  scene.add(coolRim)
  const warmFill = new DirectionalLight(0xffd8bd, 0.72)
  warmFill.position.set(-4.4, 1.6, 2.2)
  scene.add(warmFill)
}

export function prepareModel(model: Object3D) {
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
    if (Array.isArray(object.material)) {
      object.material = object.material.map((material) => {
        const copy = material.clone()
        copy.side = DoubleSide
        if ('envMapIntensity' in copy) copy.envMapIntensity = 0.72
        copy.needsUpdate = true
        return copy
      })
    } else {
      object.material = object.material.clone()
      object.material.side = DoubleSide
      if ('envMapIntensity' in object.material) object.material.envMapIntensity = 0.72
      object.material.needsUpdate = true
    }
  })
  return model
}

export function centerModel(model: Object3D) {
  const box = new Box3().setFromObject(model)
  model.position.sub(box.getCenter(new Vector3()))
  const centeredBox = new Box3().setFromObject(model)
  return { box: centeredBox, sphere: centeredBox.getBoundingSphere(new Sphere()) }
}

export function configureRenderer(renderer: WebGLRenderer) {
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
}

function getSharedRenderer(width: number, height: number) {
  if (!sharedRenderer) {
    sharedRenderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    sharedRenderer.setPixelRatio(1)
    configureRenderer(sharedRenderer)
  }
  sharedRenderer.setSize(width, height, false)
  return sharedRenderer
}

export function addContactShadow(scene: Scene, radius: number, floorY: number) {
  const plane = new Mesh(new PlaneGeometry(radius * 7.5, radius * 7.5), new ShadowMaterial({ color: 0x050506, opacity: 0.34 }))
  plane.rotation.x = -Math.PI / 2
  plane.position.y = floorY - radius * 0.015
  plane.receiveShadow = true
  scene.add(plane)
}

export function frameCamera(camera: PerspectiveCamera, sphere: Sphere, view: ModelView | 'preview', aspect: number) {
  const baseDistance = Math.max(sphere.radius / Math.sin((camera.fov * Math.PI) / 360) * (aspect < 1 ? 1.28 : 1.12), 0.1)
  const target = new Vector3(0, sphere.radius * 0.05, 0)
  const positions: Record<ModelView | 'preview', Vector3> = {
    hero: new Vector3(baseDistance * 0.52, baseDistance * 0.22, baseDistance),
    front: new Vector3(0, sphere.radius * 0.06, baseDistance),
    left: new Vector3(-baseDistance, sphere.radius * 0.06, 0),
    right: new Vector3(baseDistance, sphere.radius * 0.06, 0),
    back: new Vector3(0, sphere.radius * 0.06, -baseDistance),
    detail: new Vector3(baseDistance * 0.24, sphere.radius * 0.16, baseDistance * 0.56),
    focus: new Vector3(baseDistance * 0.18, sphere.radius * 0.3, baseDistance * 0.38),
    preview: new Vector3(baseDistance * 0.52, baseDistance * 0.22, baseDistance),
  }
  camera.position.copy(positions[view])
  camera.up.set(0, 1, 0)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return target
}

function configureViewCamera(camera: PerspectiveCamera, sphere: Sphere, view: ModelView, aspect: number, visual?: GalleryVisualType) {
  const target = frameCamera(camera, sphere, view, aspect)
  if (view === 'detail') {
    const detailTarget = visual === 'character' || visual === 'organic'
      ? new Vector3(0, sphere.radius * 0.24, sphere.radius * 0.02)
      : visual === 'vehicle'
        ? new Vector3(0, sphere.radius * 0.02, 0)
        : new Vector3(0, sphere.radius * 0.12, 0)
    camera.lookAt(detailTarget)
    camera.updateMatrixWorld()
    return detailTarget
  }
  if (view === 'focus') {
    const characterFocus = visual === 'character' || visual === 'organic'
    const vehicleFocus = visual === 'vehicle'
    const focusTarget = characterFocus
      ? new Vector3(0, sphere.radius * 0.34, sphere.radius * 0.03)
      : vehicleFocus ? new Vector3(0, sphere.radius * 0.02, sphere.radius * 0.04) : new Vector3(0, sphere.radius * 0.12, sphere.radius * 0.02)
    const focusDistance = Math.max(sphere.radius / Math.sin((camera.fov * Math.PI) / 360) * 0.72, sphere.radius * 1.35)
    camera.position.copy(characterFocus
      ? new Vector3(focusDistance * 0.1, sphere.radius * 0.34, focusDistance)
      : vehicleFocus ? new Vector3(focusDistance * 0.28, sphere.radius * 0.12, focusDistance * 0.86) : new Vector3(focusDistance * 0.14, sphere.radius * 0.14, focusDistance))
    camera.lookAt(focusTarget)
    camera.updateMatrixWorld()
    return focusTarget
  }
  return target
}

async function renderModelViews(url: string, views: ModelView[], visual: GalleryVisualType | undefined, priority: 'high' | 'normal') {
  return scheduleRender(async () => {
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { box, sphere } = centerModel(model)
    addContactShadow(scene, sphere.radius, box.min.y)
    const width = 720
    const height = 460
    const camera = new PerspectiveCamera(32, width / height, 0.001, Math.max(sphere.radius * 100, 100))
    const baseFov = camera.fov
    const renderer = getSharedRenderer(width, height)
    const snapshots: Partial<Record<ModelView, string>> = {}
    try {
      for (const view of views) {
        camera.fov = view === 'focus' ? 22 : baseFov
        camera.updateProjectionMatrix()
        configureViewCamera(camera, sphere, view, width / height, visual)
        renderer.render(scene, camera)
        snapshots[view] = renderer.domElement.toDataURL('image/jpeg', 0.9)
      }
      return snapshots
    } finally {
      background.dispose()
      scene.clear()
      disposeObjectResources(model)
      disposeObjectResources(source)
    }
  }, priority)
}

export async function createModelEvidenceImages(url: string, visual?: GalleryVisualType) {
  return renderModelViews(url, evidenceViews, visual, 'high') as Promise<Record<ModelView, string>>
}

export async function createModelPreviewImages(url: string) {
  const cacheKey = `${url}#preview`
  const cached = previewSnapshotCache.get(cacheKey)
  if (cached) return cached
  const promise = renderModelViews(url, ['hero', 'front', 'back'], undefined, 'normal')
  previewSnapshotCache.set(cacheKey, promise)
  while (previewSnapshotCache.size > previewCacheLimit) {
    const oldestKey = previewSnapshotCache.keys().next().value
    if (!oldestKey) break
    previewSnapshotCache.delete(oldestKey)
  }
  promise.catch(() => previewSnapshotCache.delete(cacheKey))
  return promise
}
