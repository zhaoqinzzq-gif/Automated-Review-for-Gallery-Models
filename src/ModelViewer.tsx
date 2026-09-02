import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ACESFilmicToneMapping, AmbientLight, Box3, CanvasTexture, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, Sphere, SpotLight, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import type { Object3D } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { createModelPreviewImages, disposeObjectResources } from './modelEvidenceRenderer'
import type { ModelView } from './modelViews'
import { loadModelAsset } from './modelAssetLoader'

function useInViewport<T extends Element>() {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
    }, { rootMargin: '240px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, visible] as const
}

function loadModel(url: string, onProgress?: (progress: number) => void) {
  return loadModelAsset(url, onProgress)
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

function setTripoBackground(scene: Scene, width: number, height: number) {
  const texture = createTripoBackground(width, height)
  scene.background = texture
  return texture
}

function addStudioLights(scene: Scene) {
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

function prepareModel(model: Object3D) {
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

function centerModel(model: Object3D) {
  const box = new Box3().setFromObject(model)
  model.position.sub(box.getCenter(new Vector3()))
  const centeredBox = new Box3().setFromObject(model)
  return { box: centeredBox, sphere: centeredBox.getBoundingSphere(new Sphere()) }
}

function configureRenderer(renderer: WebGLRenderer) {
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
}

function addContactShadow(scene: Scene, radius: number, floorY: number) {
  const plane = new Mesh(new PlaneGeometry(radius * 7.5, radius * 7.5), new ShadowMaterial({ color: 0x050506, opacity: 0.34 }))
  plane.rotation.x = -Math.PI / 2
  plane.position.y = floorY - radius * 0.015
  plane.receiveShadow = true
  scene.add(plane)
}

function frameCamera(camera: PerspectiveCamera, sphere: Sphere, view: ModelView | 'preview', aspect: number) {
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

async function createSnapshots(url: string) {
  return createModelPreviewImages(url)
}

function ModelCanvas({ url, interactive }: { url: string; interactive: boolean }) {
  const [hostRef, visible] = useInViewport<HTMLDivElement>()
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const host = hostRef.current
    if (!host || (!visible && !interactive)) return
    setError('')
    setProgress(0)
    let cancelled = false
    const scene = new Scene()
    let sourceModel: Object3D | null = null
    let preparedModel: Object3D | null = null
    let background = setTripoBackground(scene, Math.max(host.clientWidth, 1), Math.max(host.clientHeight, 1))
    const camera = new PerspectiveCamera(32, 1, 0.01, 10000)
    const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    configureRenderer(renderer)
    host.appendChild(renderer.domElement)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enabled = interactive
    controls.enablePan = interactive
    controls.screenSpacePanning = true
    addStudioLights(scene)
    const modelRoot = new Group()
    scene.add(modelRoot)
    const render = () => renderer.render(scene, camera)
    controls.addEventListener('change', render)
    const resize = () => {
      const width = Math.max(host.clientWidth, 1)
      const height = Math.max(host.clientHeight, 1)
      background.dispose()
      background = setTripoBackground(scene, width, height)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      render()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(host)
    loadModel(url, setProgress).then((source) => {
      sourceModel = source
      if (cancelled) {
        disposeObjectResources(source)
        return
      }
      const model = prepareModel(cloneSkeleton(source))
      preparedModel = model
      modelRoot.add(model)
      const { box, sphere } = centerModel(model)
      addContactShadow(scene, sphere.radius, box.min.y)
      camera.near = Math.max(sphere.radius / 1000, 0.001)
      camera.far = Math.max(sphere.radius * 100, 100)
      camera.updateProjectionMatrix()
      controls.target.copy(frameCamera(camera, sphere, 'preview', camera.aspect))
      controls.minDistance = sphere.radius * 0.5
      controls.maxDistance = sphere.radius * 12
      controls.update()
      setProgress(100)
      render()
    }).catch((loadError) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : String(loadError))
    })
    resize()
    return () => {
      cancelled = true
      resizeObserver.disconnect()
      controls.removeEventListener('change', render)
      controls.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      background.dispose()
      if (preparedModel) disposeObjectResources(preparedModel)
      if (sourceModel) disposeObjectResources(sourceModel)
      renderer.domElement.remove()
    }
  }, [hostRef, interactive, url, visible])
  return <div className="model-canvas" ref={hostRef}>{progress < 100 && !error && <div className="model-loading"><i><em style={{ width: `${progress}%` }} /></i><span>LOADING {progress}%</span></div>}{error && <div className="model-error" title={error}>MODEL LOAD FAILED</div>}</div>
}

export function ModelSnapshot({ url, view, label }: { url: string; view: ModelView; label: string }) {
  const [hostRef, visible] = useInViewport<HTMLDivElement>()
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!visible) return
    setError('')
    setSource('')
    let cancelled = false
    createSnapshots(url).then((snapshots) => {
      if (cancelled) return
      const snapshot = snapshots[view]
      if (!snapshot) throw new Error(`Preview snapshot missing: ${view}`)
      setSource(snapshot)
    }).catch((renderError) => {
      if (!cancelled) setError(renderError instanceof Error ? renderError.message : String(renderError))
    })
    return () => { cancelled = true }
  }, [url, view, visible])
  return <div className="model-snapshot" ref={hostRef}>{source && <img src={source} alt={`${label} ${view} view`}/>} {!source && !error && <div className="snapshot-loading">RENDERING</div>}{error && <div className="snapshot-loading error" title={error}>RENDER FAILED</div>}<span>{view.toUpperCase()} VIEW</span></div>
}

export function ModelPreview({ url, label }: { url: string; label: string }) {
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false) }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', close)
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', close) }
  }, [expanded])
  return <><button className="model-preview" type="button" onClick={() => setExpanded(true)} aria-label={`Open ${label} model viewer`}><ModelCanvas url={url} interactive={false}/><span className="model-preview-label">3D VIEW</span><span className="model-preview-expand">↗</span></button>{expanded && createPortal(<div className="model-modal" role="dialog" aria-modal="true" aria-label={label} onMouseDown={() => setExpanded(false)}><section className="model-modal-panel" onMouseDown={(event) => event.stopPropagation()}><header><div><span>INTERACTIVE MODEL VIEWER</span><b>{label}</b></div><small>拖拽旋转 · 滚轮缩放 · 右键平移</small><button type="button" onClick={() => setExpanded(false)}>×</button></header><ModelCanvas url={url} interactive/></section></div>, document.body)}</>
}
