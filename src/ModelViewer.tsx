import { useEffect, useRef, useState } from 'react'
import { Scene, WebGLRenderer } from 'three'
import type { Object3D, Sphere } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { addContactShadow, addStudioLights, centerModel, configureRenderer, disposeObjectResources, frameCamera, prepareModel, setTripoBackground } from './modelEvidenceRenderer'
import { loadModelAsset } from './modelAssetLoader'
import { saveInspectionCamera } from './inspectionCamera'
import { createModelViewerCamera, createViewerNavigation } from './viewerNavigation'
import { createInspectionChannels } from './inspectionChannels'
import { applyInspectionLighting } from './inspectionLighting'
import type { IssueScreenshot } from './issueEvidence'

export type EvidenceChannel = NonNullable<IssueScreenshot['comparison']>
export type ModelEvidenceView = { screenshot: IssueScreenshot; channel: EvidenceChannel; region: string }
export type SelectModelEvidence = (view: ModelEvidenceView) => void
const channelLabels: Record<EvidenceChannel, string> = { detail: '材质', baseColor: '无光照颜色', geometry: '几何', normalOnly: '灰色法线', withoutNormal: '关闭法线' }

export function ModelPreview({ url, label, evidence, onClearEvidence, focused = false, onToggleFocus }: { url: string; label: string; evidence?: ModelEvidenceView | null; onClearEvidence: () => void; focused?: boolean; onToggleFocus?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<HTMLElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [viewerMessage, setViewerMessage] = useState('')
  useEffect(() => {
    const update=()=>setFullscreen(document.fullscreenElement===viewerRef.current)
    document.addEventListener('fullscreenchange',update)
    return ()=>document.removeEventListener('fullscreenchange',update)
  },[])
  const toggleFullscreen=async()=>{
    try { setViewerMessage('');if(document.fullscreenElement===viewerRef.current)await document.exitFullscreen();else await viewerRef.current?.requestFullscreen() }
    catch { setViewerMessage('当前浏览器未允许全屏，可使用专注查看。') }
  }
  const evidenceRef = useRef(evidence)
  const applyViewRef = useRef<(view?: ModelEvidenceView | null) => void>(() => {})
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('正在加载模型')
  const assetUrl = evidence?.screenshot.modelUrl ?? url

  useEffect(() => {
    evidenceRef.current = evidence
    applyViewRef.current(evidence)
  }, [evidence])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect() } }, { rootMargin: '160px' })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host || !visible) return
    setProgress(0)
    setError('')
    setStatus('正在加载模型')
    let cancelled = false
    let applying = false
    let selected: ModelEvidenceView | null = null
    let sourceModel: Object3D | undefined
    let model: Object3D | undefined
    let sphere: Sphere | undefined
    let channels: ReturnType<typeof createInspectionChannels> | undefined
    let navigation: ReturnType<typeof createViewerNavigation> | undefined
    const scene = new Scene()
    const camera = createModelViewerCamera()
    let renderer: WebGLRenderer
    try { renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : '3D视窗初始化失败'); return }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    configureRenderer(renderer)
    renderer.domElement.setAttribute('aria-label', label + ' · 主3D视窗')
    renderer.domElement.tabIndex = 0
    renderer.domElement.dataset.modelUrl = assetUrl
    host.appendChild(renderer.domElement)
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = false
    controls.screenSpacePanning = true
    controls.enabled = false

    const render = () => {
      if (cancelled || applying || navigation?.changing || !model || !sphere || !channels) return
      try {
        navigation?.updateClipping()
        configureRenderer(renderer)
        channels.display(selected?.channel ?? 'detail', scene, renderer)
        const restoreLights = selected?.screenshot.lighting === 'inspection' ? applyInspectionLighting(scene, camera, sphere.radius) : () => {}
        try { renderer.render(scene, camera) } finally { restoreLights() }
        renderer.domElement.dataset.camera = JSON.stringify(saveInspectionCamera(camera))
        renderer.domElement.dataset.channel = selected?.channel ?? 'detail'
        renderer.domElement.dataset.viewMode = selected ? 'evidence-focus' : 'model'
        renderer.domElement.dataset.orbitTarget = JSON.stringify(controls.target.toArray())
        renderer.domElement.dataset.lighting = selected?.screenshot.lighting ?? 'studio'
      } catch (failure) { setError(failure instanceof Error ? failure.message : '3D视窗渲染失败') }
    }
    const resize = () => {
      const availableWidth = Math.max(host.clientWidth, 1)
      const availableHeight = Math.max(host.clientHeight, 1)
      renderer.setSize(Math.round(availableWidth), Math.round(availableHeight), false)
      renderer.domElement.style.width = availableWidth + 'px'
      renderer.domElement.style.height = availableHeight + 'px'
      camera.aspect = availableWidth / availableHeight
      camera.updateProjectionMatrix()
      render()
    }
    const applyView = (view?: ModelEvidenceView | null) => {
      if (!model || !sphere || !channels || !navigation || cancelled) return
      applying = true
      setError('')
      try {
        if (view?.screenshot.camera) {
          selected = view
          navigation.focusEvidence(view.screenshot.camera)
          setStatus('已定位疑点 · ' + channelLabels[view.channel] + ' · 拖拽旋转，右键平移，滚轮缩放，双击聚焦')
        } else {
          selected = null
          camera.copy(createModelViewerCamera(Math.max(host.clientWidth, 1) / Math.max(host.clientHeight, 1)))
          controls.target.copy(frameCamera(camera, sphere, 'preview', camera.aspect))
          navigation.useWholeModel()
          controls.update()
          setStatus('整体视角 · 拖拽旋转，右键平移，滚轮缩放，双击聚焦')
        }
        resize()
      } catch (failure) { setError(failure instanceof Error ? failure.message : '疑点定位失败，可查看原证据图') }
      finally { applying = false; render() }
    }
    applyViewRef.current = applyView
    const onChange = () => { render() }
    controls.addEventListener('change', onChange)
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(host)
    resize()
    loadModelAsset(assetUrl, value => { if (!cancelled) setProgress(Math.min(value, 95)) }).then(source => {
      if (cancelled) { disposeObjectResources(source); return }
      sourceModel = source
      model = prepareModel(cloneSkeleton(source))
      scene.add(model)
      const bounds = centerModel(model)
      sphere = bounds.sphere
      addContactShadow(scene, sphere.radius, bounds.box.min.y)
      model.updateMatrixWorld(true)
      channels = createInspectionChannels(model)
      controls.enabled = true
      navigation = createViewerNavigation({
        camera, controls, canvas:renderer.domElement, model, sphere,
        aspect:() => Math.max(host.clientWidth,1) / Math.max(host.clientHeight,1),
        onRefocus:() => {
          setStatus('已重新聚焦 · 拖拽旋转，右键平移，滚轮缩放，双击聚焦')
          resize()
        },
      })
      applyView(evidenceRef.current)
      setProgress(100)
    }).catch(failure => { if (!cancelled) { setError(failure instanceof Error ? failure.message : '模型加载失败'); setStatus('模型加载失败') } })
    return () => {
      cancelled = true
      applyViewRef.current = () => {}
      resizeObserver.disconnect()
      controls.removeEventListener('change', onChange)
      navigation?.dispose()
      controls.dispose()
      channels?.dispose()
      disposeObjectResources(scene)
      if (sourceModel) disposeObjectResources(sourceModel)
      scene.traverse(object => { if ('shadow' in object) (object.shadow as { dispose?: () => void })?.dispose?.() })
      scene.clear()
      background.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [assetUrl, visible, label])

  return <section ref={viewerRef} className="main-model-viewer" aria-label={label + ' · 模型查看器'}>
    <header className="main-viewer-toolbar"><strong>{evidence ? `疑点定位 · ${evidence.region}` : '3D 查看器'}</strong><div>
      {onToggleFocus ? <button type="button" aria-pressed={focused} onClick={onToggleFocus}>{focused ? '退出专注' : '专注查看'}</button> : null}
      <button type="button" onClick={() => void toggleFullscreen()}>{fullscreen ? '退出全屏' : '全屏'}</button>
      {evidence ? <button type="button" disabled={progress < 100} onClick={() => applyViewRef.current(evidence)}>重新定位疑点</button> : null}
      <button type="button" disabled={progress < 100} onClick={() => { onClearEvidence(); applyViewRef.current(null) }}>查看完整模型</button>
    </div></header>
    <div className="main-model-stage"><div className="main-model-canvas" ref={hostRef} />
      {progress < 100 && !error ? <div className="model-loading"><i><em style={{ width: progress + '%' }} /></i><span>加载模型 {progress}%</span></div> : null}
      {error ? <div className="model-error" role="alert">{error}</div> : null}
    </div>
    <p className="main-viewer-status" role="status">{viewerMessage || status}</p>
  </section>
}
