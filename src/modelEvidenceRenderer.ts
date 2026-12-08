import { fitEvidenceClipping } from './evidenceCameraClipping'
import { evidenceCanvas, canvasJpeg, decodeEvidenceImage } from './evidenceCanvas'
import { materialAuditVersion } from './materialResourceAudit'
import { auditLoadedMaterialResources } from './materialResourceLoaded'
import { boundaryInspectionCamera } from './boundaryInspectionCamera'
import { geometryPrecheckVersion, runGeometryPrecheck, type GeometryPrecheck } from './geometryPrecheck'
import { ACESFilmicToneMapping, AmbientLight, Box3, CanvasTexture, DirectionalLight, DoubleSide, FrontSide, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, Sphere, SpotLight, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import type { Object3D } from 'three'
import { skinWeightAuditVersion, type SkinWeightAudit, type RigInfo } from './skinWeightAudit.ts'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { evidenceViews } from './modelViews'
import type { ModelView } from './modelViews'
import type { GalleryIssueEvidence, GalleryVisualType } from './galleryEvaluation'
import { loadModelAsset } from './modelAssetLoader'
import { applyMaterialRenderPolicy, disableMaterialHighlights } from './diffuseMaterial'
import { issueRenderSize, normalizeIssueLocations, paddedIssueLocation, type IssueLocation, type IssueScreenshot } from './issueEvidence'
import type { InspectionTarget, LocalInspectionEvidence } from './localInspection'
import type { LocalViewPlan } from './localViewPlanner'
import { adjustedInspectionCamera, cropInspectionCamera } from './inspectionCamera'
import { adjustedRegionCamera } from './regionInspectionCamera'
import { createInspectionChannels } from './inspectionChannels'
import { applyInspectionLighting } from './inspectionLighting'
import { restoreInspectionCamera, saveInspectionCamera } from './inspectionCamera'

const previewSnapshotCache = new Map<string, Promise<Partial<Record<ModelView, string>>>>()
const previewCacheLimit = 24
let sharedRenderer: WebGLRenderer | null = null
type RenderTask<T> = { priority: 'high' | 'normal'; run: () => Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void }
const renderTasks: Array<RenderTask<unknown>> = []
let renderTaskRunning = false

export function loadModel(url: string, onProgress?: (progress: number) => void) {
  return loadModelAsset(url, onProgress)
}

export async function inspectModelResources(url: string) {
  const model = await loadModel(url)
  const materials = new Set<object>()
  let meshCount = 0
  let triangleCount = 0
  let uvMeshCount = 0
  try {
    model.traverse((object) => {
      if (!(object instanceof Mesh)) return
      meshCount += 1
      triangleCount += Math.floor((object.geometry.index?.count ?? object.geometry.getAttribute('position')?.count ?? 0) / 3)
      if (object.geometry.getAttribute('uv')) uvMeshCount += 1
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material)
      }
    })
    const resourceScan = auditLoadedMaterialResources(model, model.userData.materialResources)
    return { meshCount, triangleCount, uvMeshCount, materialCount: materials.size, textureCount: resourceScan.textureCount, materialResources: resourceScan.audit, rig: model.userData.rig, skinWeightAudit: model.userData.skinWeightAudit }
  } finally {
    disposeObjectResources(model)
  }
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
          const image = (value as { image?: { close?: () => void } }).image
          image?.close?.()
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
  const canvas = evidenceCanvas(width, height)
  const context = canvas.getContext('2d')! as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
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
        applyMaterialRenderPolicy(copy)
        copy.needsUpdate = true
        return copy
      })
    } else {
      object.material = object.material.clone()
      object.material.side = DoubleSide
      applyMaterialRenderPolicy(object.material)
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
    sharedRenderer = new WebGLRenderer({ canvas: evidenceCanvas(width, height), antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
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
    front: new Vector3(0, sphere.radius * 0.05, baseDistance),
    left: new Vector3(-baseDistance, sphere.radius * 0.05, 0),
    right: new Vector3(baseDistance, sphere.radius * 0.05, 0),
    back: new Vector3(0, sphere.radius * 0.05, -baseDistance),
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

async function renderModelViews(url: string, views: ModelView[], visual: GalleryVisualType | undefined, priority: 'high' | 'normal', saved?: Partial<Record<ModelView, IssueScreenshot>>) {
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
        const cameraClipping = fitEvidenceClipping(camera, box, model)
        renderer.render(scene, camera)
        snapshots[view] = await canvasJpeg(renderer.domElement, 0.9)
        if (saved) saved[view] = { cameraClipping, status: 'ready', evidenceScope: 'global', viewName: view, detail: snapshots[view], camera: saveInspectionCamera(camera), width, height, modelUrl: url, lighting: 'studio', note: '全局原始视图证据，未额外取景或裁切。' }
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

export async function createModelEvidenceImages(url: string, visual?: GalleryVisualType, saved?: Partial<Record<ModelView, IssueScreenshot>>) {
  return renderModelViews(url, evidenceViews, visual, 'high', saved) as Promise<Record<ModelView, string>>
}

// List-only snapshots share the preview queue; AI evidence keeps its existing priority and settings.
export async function createModelThumbnailImage(url: string, cancelled: () => boolean = () => false) {
  return scheduleRender(async () => {
    const checkCancelled = () => { if (cancelled()) throw new Error('Preview render cancelled') }
    checkCancelled()
    const source = await loadModel(url)
    const scene = new Scene()
    let background: ReturnType<typeof setTripoBackground> | undefined
    try {
      checkCancelled()
      background = setTripoBackground(scene, 160, 160)
      addStudioLights(scene)
      // Small list images do not need shadow-map passes. This affects only this temporary scene.
      scene.traverse(object => { object.castShadow = false })
      const model = prepareModel(cloneSkeleton(source))
      scene.add(model)
      const { sphere } = centerModel(model)
      const camera = new PerspectiveCamera(32, 1, .001, Math.max(sphere.radius * 100, 100))
      frameCamera(camera, sphere, 'hero', 1)
      fitEvidenceClipping(camera, new Box3().setFromObject(model), model)
      const renderer = getSharedRenderer(160, 160)
      renderer.render(scene, camera)
      return await canvasJpeg(renderer.domElement, .8)
    } finally {
      disposeObjectResources(scene)
      disposeObjectResources(source)
      scene.traverse(object => { if ('shadow' in object) (object.shadow as { dispose?: () => void })?.dispose?.() })
      scene.clear()
      background?.dispose()
    }
  }, 'normal')
}

export async function createModelPreviewImages(url: string) {
  const cacheKey = `${url}#preview`
  const cached = previewSnapshotCache.get(cacheKey)
  if (cached) return cached
  const promise = renderModelViews(url, ['hero', 'front', 'left', 'right', 'back'], undefined, 'normal')
  previewSnapshotCache.set(cacheKey, promise)
  while (previewSnapshotCache.size > previewCacheLimit) {
    const oldestKey = previewSnapshotCache.keys().next().value
    if (!oldestKey) break
    previewSnapshotCache.delete(oldestKey)
  }
  promise.catch(() => previewSnapshotCache.delete(cacheKey))
  return promise
}

async function annotatedOverview(source: string | undefined, location: IssueLocation) {
  if (!source) throw new Error('问题视角的原始截图不可用')
  const image = await decodeEvidenceImage(source)
  const canvas = evidenceCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('截图标注不可用')
  context.drawImage(image, 0, 0)
  context.strokeStyle = '#ffcc33'
  context.lineWidth = 3
  context.strokeRect(location.x * canvas.width, location.y * canvas.height, location.width * canvas.width, location.height * canvas.height)
  return canvasJpeg(canvas, 0.88)
}

export async function createIssueEvidenceImages(url: string, visual: GalleryVisualType, issues: GalleryIssueEvidence[], images: Partial<Record<ModelView, string>>, mode: 'inspection' | 'defect' = 'defect'): Promise<GalleryIssueEvidence[]> {
  const results = issues.map((issue) => ({
    ...issue,
    screenshot: { status: 'unlocated', note: '未提供可靠的区域坐标；没有生成猜测性的局部截图。' } as IssueScreenshot,
  }))
  const located = results.map((issue, index) => ({ index, location: normalizeIssueLocations(issue.locations, issue.evidenceViews)[0], saved: issues[index].screenshot }))
    .filter((item) => (item.saved?.camera && item.saved.defectBounds) || (item.location && images[item.location.view])).slice(0, 12)
  if (!located.length) return results
  return scheduleRender(async () => {
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { box, sphere } = centerModel(model)
    addContactShadow(scene, sphere.radius, box.min.y)
    const camera = new PerspectiveCamera(32, 720 / 460, 0.001, Math.max(sphere.radius * 100, 100))
    const channels = createInspectionChannels(model)
    try {
      for (const { index, location, saved } of located) {
        try {
          if (saved?.camera && saved.defectBounds) {
            const selectedCamera = cropInspectionCamera(saved.camera, saved.defectBounds)
            const view = selectedCamera.view!
            const aspect = view.width / view.height
            const renderer = getSharedRenderer(aspect >= 1 ? 1024 : Math.max(1, Math.round(1024 * aspect)), aspect >= 1 ? Math.max(1, Math.round(1024 / aspect)) : 1024)
            const restoreLights = saved.lighting === 'inspection' ? applyInspectionLighting(scene, selectedCamera, sphere.radius) : () => {}
            try { results[index].screenshot = { ...saved, ...await channels.captureAsync(scene, selectedCamera, renderer), status: 'ready', defectBounds: undefined, crop: undefined, note: saved.note || '沿实际观察机位收紧取景，同机位通道对照。' } } finally { restoreLights() }
            continue
          }
          const overview = await annotatedOverview(images[location.view], location)
          const crop = paddedIssueLocation(location, mode)
          const size = issueRenderSize(crop)
          const renderer = getSharedRenderer(size.width, size.height)
          camera.clearViewOffset()
          camera.aspect = 720 / 460
          camera.fov = location.view === 'focus' ? 22 : 32
          camera.updateProjectionMatrix()
          configureViewCamera(camera, sphere, location.view, 720 / 460, visual)
          camera.setViewOffset(720, 460, crop.x * 720, crop.y * 460, crop.width * 720, crop.height * 460)
          results[index].screenshot = {
            ...await channels.captureAsync(scene, camera, renderer),
            status: 'ready', location, crop, overview, source: 'original',
          }
        } catch (error) {
          results[index].screenshot = saved?.detail ? { ...saved, status: 'ready', note: `收紧取景失败，保留实际复核图：${error instanceof Error ? error.message : '未知渲染错误'}` } : { status: 'error', note: `局部截图失败：${error instanceof Error ? error.message : '未知渲染错误'}，原始评分保留。` }
        } finally {
          scene.overrideMaterial = null
          camera.clearViewOffset()
        }
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
      }
      return results
    } finally {
      channels.dispose()
      background.dispose()
      scene.remove(model)
      disposeObjectResources(scene)
      scene.clear()
      disposeObjectResources(model)
      disposeObjectResources(source)
    }
  }, 'high')
}

export async function createComputedInspectionImages(url: string, visual: GalleryVisualType, targets: LocalInspectionEvidence[], onProgress?: (message: string) => void): Promise<LocalInspectionEvidence[]> {
  return scheduleRender(async () => {
    const { buildSurfaceIndex, planLocalView, cameraForLocalView } = await import('./localViewPlanner')
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { sphere } = centerModel(model)
    model.updateMatrixWorld(true)
    const channels = createInspectionChannels(model)
    const results = targets.map((target) => ({ ...target }))
    try {
      let surfaceIndex
      try {
        surfaceIndex = await buildSurfaceIndex(model, onProgress)
      } catch (error) {
        const reason = `无法建立当前姿态的网格可见性索引：${error instanceof Error ? error.message : '未知错误'}；保留原局部图并转人工复核。`
        for (const target of results) target.computedView = { status: 'error', reason, candidateCount: 0, sampledSurfaceCount: 0 }
        return results
      }
      for (const target of results) {
        if (target.geometryCandidate?.source === 'topology_boundary') {
          const selected = boundaryInspectionCamera(surfaceIndex, target.geometryCandidate, sphere.radius)
          target.computedView = { status: selected && selected.visibleFraction >= .25 ? 'ready' : 'partial', reason: '按真实边界坐标枚举外部方向，选择可见边缘最多的机位；不按剪影空隙定位。', candidateCount: selected?.candidateCount ?? 0, sampledSurfaceCount: target.geometryAnchors?.length ?? 0, visibleFraction: selected?.visibleFraction }
          if (selected && selected.visibleFraction >= .25) {
            target.screenshot = { ...await channels.captureAsync(scene, selected.camera, getSharedRenderer(1024, 1024)), status: 'ready', source: 'original', note: '真实开放边界坐标机位；仅判断当前可见结构，不追查隐藏内壁。' }
          } else target.screenshot = { status: 'unlocated', note: '本地未找到足够可见的边界机位；记录后跳过专项，不追加定位请求。' }
          continue
        }
        const location = normalizeIssueLocations(target.locations, evidenceViews)[0]
        if (!location || target.applicability === 'not_applicable') {
          target.computedView = { status: target.applicability === 'not_applicable' ? 'unlocated' : 'error', reason: target.applicability === 'not_applicable' ? '该区域不适用；未猜测机位。' : '没有可靠的语义区域框，未猜测机位。', candidateCount: 0, sampledSurfaceCount: 0 }
          continue
        }
        onProgress?.(`计算关键区域完整观察机位：${target.region}`)
        const sourceCamera = new PerspectiveCamera(location.view === 'focus' ? 22 : 32, 720 / 460, 0.001, Math.max(sphere.radius * 100, 100))
        configureViewCamera(sourceCamera, sphere, location.view, 720 / 460, visual)
        const plan = planLocalView(surfaceIndex, sourceCamera, location, target.geometryAnchors)
        target.computedView = {
          status: plan.status === 'unlocated' ? 'unlocated' : plan.status === 'sampled_surface_only' ? 'ready' : 'partial',
          reason: plan.reason,
          candidateCount: plan.candidateCount,
          sampledSurfaceCount: plan.samples.length,
          visibleFraction: plan.selected?.visibleFraction,
          frontality: plan.selected?.frontality,
          coverage: plan.selected?.coverage,
          selectedOriginal: plan.selectedOriginal,
        }
        if (!plan.target || !plan.radius || !plan.selected) continue
        try {
          let camera: PerspectiveCamera
          let renderer: WebGLRenderer
          if (plan.selectedOriginal) {
            const crop = paddedIssueLocation(location, 'inspection')
            const size = issueRenderSize(crop)
            renderer = getSharedRenderer(size.width, size.height)
            sourceCamera.setViewOffset(720, 460, crop.x * 720, crop.y * 460, crop.width * 720, crop.height * 460)
            camera = sourceCamera
          } else {
            renderer = getSharedRenderer(1024, 1024)
            camera = cameraForLocalView(plan.selected.position, plan.target, plan.radius)
          }
          target.screenshot = { ...await channels.captureAsync(scene, camera, renderer), status: 'ready', source: 'original', note: `程序根据目标区域表面采样并枚举 ${plan.candidateCount} 个候选方向，按可见率、遮挡和正视程度选择机位；${plan.reason}` }
        } catch (error) {
          target.computedView = { ...target.computedView, status: 'error', reason: `计算机位渲染失败：${error instanceof Error ? error.message : '未知错误'}` }
        } finally {
          sourceCamera.clearViewOffset()
        }
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
      }
      return results
    } finally {
      channels.dispose()
      background.dispose()
      scene.remove(model)
      disposeObjectResources(scene)
      scene.clear()
      disposeObjectResources(model)
      disposeObjectResources(source)
    }
  }, 'high')
}

export async function relightInspectionImages(url: string, screenshots: IssueScreenshot[]): Promise<IssueScreenshot[]> {
  return scheduleRender(async () => {
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { sphere } = centerModel(model)
    const channels = createInspectionChannels(model)
    try {
      const relit: IssueScreenshot[] = []
      for (const screenshot of screenshots) {
        if (!screenshot.camera || screenshot.status !== 'ready') { relit.push(screenshot); continue }
        const camera = restoreInspectionCamera(screenshot.camera)
        const restoreLights = applyInspectionLighting(scene, camera, sphere.radius)
        try {
          const renderer = getSharedRenderer(screenshot.width ?? 1024, screenshot.height ?? 1024)
          relit.push({ ...screenshot, ...await channels.captureAsync(scene, camera, renderer), lighting: 'inspection' as const, modelUrl: url, note: '同机位检查照明；各通道使用相同光源，改变光照本身不是缺陷。' })
        } finally { restoreLights() }
      }
      return relit
    } finally { channels.dispose(); background.dispose(); scene.remove(model); disposeObjectResources(model); disposeObjectResources(source) }
  }, 'high')
}

export async function createAdjustedInspectionImages(url: string, targets: LocalInspectionEvidence[], onProgress?: (message: string) => void): Promise<LocalInspectionEvidence[]> {
  return scheduleRender(async () => {
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { box, sphere } = centerModel(model)
    addContactShadow(scene, sphere.radius, box.min.y)
    model.updateMatrixWorld(true)
    const channels = createInspectionChannels(model)
    const results = targets.map((target) => ({ ...target, initialFinding: target.finding }))
    try {
      const { buildSurfaceIndex } = await import('./localViewPlanner')
      const surface = await buildSurfaceIndex(model, onProgress)
      for (const target of results) {
        const adjustment = target.finding?.cameraAdjustment
        if (!adjustment || !target.screenshot?.camera) continue
        onProgress?.(`调整观察机位：${target.region}`)
        try {
          const { camera, hit } = target.screenshot.evidenceFraming === 'region'
            ? adjustedRegionCamera(surface, target.screenshot.camera, target.screenshot.regionCamera ?? target.screenshot.camera, adjustment)
            : adjustedInspectionCamera(surface, target.screenshot.camera, adjustment)
          const renderer = getSharedRenderer(1024, 1024)
          const restoreLights = target.screenshot.lighting === 'inspection' ? applyInspectionLighting(scene, camera, sphere.radius) : () => {}
          try { target.alternateScreenshot = { ...await channels.captureAsync(scene, camera, renderer), lighting: target.screenshot.lighting, evidenceFraming: target.screenshot.evidenceFraming, regionCamera: target.screenshot.regionCamera, status: 'ready', source: 'adjusted', adjustment: { yaw: adjustment.yaw, pitch: adjustment.pitch, anchor: hit.point.toArray(), triangle: hit.triangle, mesh: hit.meshName } } } finally { restoreLights() }
          target.adjustmentNote = `已执行一次调整：${adjustment.reason}；是否看清由下一次复核确认。`
        } catch (error) {
          target.adjustmentNote = `机位调整未完成：${error instanceof Error ? error.message : '未知渲染错误'}；保留原始证据。`
        }
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
      }
      return results
    } finally {
      channels.dispose()
      background.dispose()
      scene.remove(model)
      disposeObjectResources(scene)
      scene.clear()
      disposeObjectResources(model)
      disposeObjectResources(source)
    }
  }, 'high')
}

export interface LocalViewExperiment {
  region: string
  seed: InspectionTarget
  plan: LocalViewPlan
  original?: string
  detail?: string
  geometry?: string
  transparencyApproximation?: boolean
}

export async function runLocalViewExperiment(url: string, visual: GalleryVisualType, targets: InspectionTarget[], onProgress?: (message: string) => void): Promise<LocalViewExperiment[]> {
  return scheduleRender(async () => {
    const { buildSurfaceIndex, planLocalView, cameraForLocalView } = await import('./localViewPlanner')
    const source = await loadModel(url)
    const scene = new Scene()
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const model = prepareModel(cloneSkeleton(source))
    scene.add(model)
    const { sphere } = centerModel(model)
    model.updateMatrixWorld(true)
    const gray = new MeshStandardMaterial({ color: '#b9bec5', roughness: 0.8, metalness: 0, side: FrontSide })
    disableMaterialHighlights(gray)
    const results: LocalViewExperiment[] = []
    try {
      const surfaceIndex = await buildSurfaceIndex(model, onProgress)
      for (const target of targets.slice(0, 4)) {
        onProgress?.(`计算局部机位：${target.region}`)
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
        const location = normalizeIssueLocations(target.locations, evidenceViews)[0]
        if (!location || target.applicability === 'not_applicable') {
          results.push({ region: target.region, seed: target, plan: { status: 'unlocated', reason: target.applicability === 'not_applicable' ? '此候选不适用；未猜测部位。' : '没有可靠部位候选框；需要补充语义定位。', samples: [], candidateCount: 0, missedRays: 0 } })
          continue
        }
        const sourceCamera = new PerspectiveCamera(location.view === 'focus' ? 22 : 32, 720 / 460, 0.001, Math.max(sphere.radius * 100, 100))
        configureViewCamera(sourceCamera, sphere, location.view, 720 / 460, visual)
        const plan = planLocalView(surfaceIndex, sourceCamera, location, target.geometryAnchors)
        const result: LocalViewExperiment = { region: target.region, seed: target, plan, transparencyApproximation: surfaceIndex.transparencyApproximation }
        if (plan.target && plan.radius && plan.selected) {
          const crop = paddedIssueLocation(location, 'defect')
          const size = issueRenderSize(crop)
          const renderer = getSharedRenderer(size.width, size.height)
          sourceCamera.setViewOffset(720, 460, crop.x * 720, crop.y * 460, crop.width * 720, crop.height * 460)
          scene.overrideMaterial = null
          fitEvidenceClipping(sourceCamera, new Box3().setFromObject(model), model)
          renderer.render(scene, sourceCamera)
          result.original = await canvasJpeg(renderer.domElement, 0.94)
          const camera = plan.selectedOriginal ? sourceCamera : cameraForLocalView(plan.selected.position, plan.target, plan.radius)
          if (!plan.selectedOriginal) renderer.setSize(1024, 1024, false)
          fitEvidenceClipping(camera, new Box3().setFromObject(model), model)
          renderer.render(scene, camera)
          result.detail = await canvasJpeg(renderer.domElement, 0.94)
          scene.overrideMaterial = gray
          renderer.render(scene, camera)
          result.geometry = await canvasJpeg(renderer.domElement, 0.92)
          scene.overrideMaterial = null
          if (renderer.getContext().isContextLost()) throw new Error('局部实验渲染上下文丢失')
        }
        results.push(result)
      }
      return results
    } finally {
      scene.overrideMaterial = null
      gray.dispose()
      background.dispose()
      scene.clear()
      disposeObjectResources(model)
      disposeObjectResources(source)
    }
  }, 'high')
}

/** Uses the same serial GPU work lane to keep concurrent batches from parsing many assets at once. */
const assetPrecheckCache = new Map<string,Promise<{geometry:GeometryPrecheck;textureCount:number;materialResources:import('./materialResourceAudit').MaterialResourceAudit;skinWeightAudit:SkinWeightAudit;rig:RigInfo}>>()
export async function inspectAssetForPolicy(url: string, version?:string) {
  const key=version?url+'#'+version+'#'+geometryPrecheckVersion+'#'+materialAuditVersion+'#'+skinWeightAuditVersion:undefined
  if(key&&assetPrecheckCache.has(key))return assetPrecheckCache.get(key)!
  const promise = scheduleRender(async () => {
    const source = await loadModel(url)
    try {
      const resourceScan = auditLoadedMaterialResources(source, source.userData.materialResources)
      const textureCount = resourceScan.textureCount
      let geometry:GeometryPrecheck
      try { geometry=runGeometryPrecheck(source) }
      catch(error) { geometry={status:'unavailable',triangleCount:0,meshCount:0,skinnedMeshCount:0,profile:'unknown',candidates:[],boundaryStats:{openEdges:0,nonManifoldEdges:0,components:0,skippedLargeMeshes:true},checkedViews:[],reason:error instanceof Error?error.message:'几何预检失败'} }
      return {geometry,textureCount,materialResources:resourceScan.audit,skinWeightAudit:source.userData.skinWeightAudit as SkinWeightAudit,rig:source.userData.rig as RigInfo}
    } finally { disposeObjectResources(source) }
  }, 'high')
  if(key){assetPrecheckCache.set(key,promise);while(assetPrecheckCache.size>8)assetPrecheckCache.delete(assetPrecheckCache.keys().next().value!);promise.then(value=>{if(value.geometry.status!=='ready')assetPrecheckCache.delete(key)},()=>assetPrecheckCache.delete(key))}
  return promise
}
