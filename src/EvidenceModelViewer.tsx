import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Scene, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { addContactShadow, addStudioLights, centerModel, configureRenderer, disposeObjectResources, prepareModel, setTripoBackground } from './modelEvidenceRenderer'
import { loadModelAsset } from './modelAssetLoader'
import { saveInspectionCamera } from './inspectionCamera'
import { createModelViewerCamera, createViewerNavigation } from './viewerNavigation'
import { createInspectionChannels } from './inspectionChannels'
import { applyInspectionLighting } from './inspectionLighting'
import type { IssueScreenshot } from './issueEvidence'

type Channel = 'detail' | 'baseColor' | 'geometry' | 'normalOnly' | 'withoutNormal'
const channelLabels: Record<Channel, string> = { detail: '材质', baseColor: '无光照颜色', geometry: '几何', normalOnly: '灰色法线', withoutNormal: '关闭法线' }

export function EvidenceModelViewer({ modelUrl, screenshot, initialChannel = 'detail', region, onClose }: { modelUrl: string; screenshot: IssueScreenshot; initialChannel?: Channel; region: string; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const resetView = useRef<() => void>(() => {})
  const changeChannel = useRef<(channel: Channel) => void>(() => {})
  const [channel, setChannel] = useState<Channel>(initialChannel)
  const [status, setStatus] = useState('正在加载模型并定位疑点…')
  const [error, setError] = useState('')
  useEffect(() => {
    const previous = document.body.style.overflow
    const focused = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'Tab') {
        const elements = [...(host.current?.closest('[role="dialog"]')?.querySelectorAll<HTMLElement>('button,select,[tabindex="0"]') ?? [])].filter((element) => !(element as HTMLButtonElement).disabled)
        if (!elements.length) return
        const first = elements[0], last = elements.at(-1)!
        if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault() }
        else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault() }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', keydown); focused?.focus() }
  }, [onClose])
  useEffect(() => {
    if (!host.current || !screenshot.camera) return
    const container = host.current
    let cancelled = false
    let release = () => {}
    const saved = screenshot.camera
    const scene = new Scene()
    const camera = createModelViewerCamera()
    const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    configureRenderer(renderer)
    const width = screenshot.width ?? 1024
    const height = screenshot.height ?? Math.round(width / (saved.view ? saved.view.width / saved.view.height : saved.aspect))
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.tabIndex = 0
    renderer.domElement.setAttribute('aria-label', '疑点定位交互式3D模型')
    container.append(renderer.domElement)
    const background = setTripoBackground(scene, 1024, 1024)
    addStudioLights(scene)
    loadModelAsset(modelUrl).then((source) => {
      if (cancelled) { disposeObjectResources(source); return }
      const model = prepareModel(cloneSkeleton(source))
      scene.add(model)
      const { box, sphere } = centerModel(model)
      addContactShadow(scene, sphere.radius, box.min.y)
      model.updateMatrixWorld(true)
      const channels = createInspectionChannels(model)
      let activeChannel = initialChannel
      let navigation: ReturnType<typeof createViewerNavigation> | undefined
      const render = () => {
        if (navigation?.changing || cancelled) return
        navigation?.updateClipping()
        configureRenderer(renderer)
        channels.display(activeChannel, scene, renderer)
        const restoreLights = screenshot.lighting === 'inspection' ? applyInspectionLighting(scene, camera, sphere.radius) : () => {}
        try { renderer.render(scene, camera) } finally { restoreLights() }
        renderer.domElement.dataset.camera = JSON.stringify(saveInspectionCamera(camera))
        renderer.domElement.dataset.channel = activeChannel
        renderer.domElement.dataset.viewMode = 'evidence-focus'
      }
      const controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = false
      controls.screenSpacePanning = true
      navigation = createViewerNavigation({camera,controls,canvas:renderer.domElement,model,sphere,aspect:() => width/height,onRefocus:() => {
        setStatus('已重新聚焦 · 拖拽旋转，右键平移，滚轮缩放，双击聚焦')
        render()
      }})
      const reset = () => {
        navigation!.focusEvidence(saved)
        setStatus('已定位疑点 · 拖拽旋转，右键平移，滚轮缩放，双击聚焦')
        render()
      }
      controls.addEventListener('change', render)
      resetView.current = reset
      changeChannel.current = (value) => { activeChannel = value; render() }
      reset()
      release = () => { controls.removeEventListener('change', render); navigation?.dispose(); controls.dispose(); channels.dispose(); disposeObjectResources(model); disposeObjectResources(source) }
    }).catch((failure) => { if (!cancelled) { setError(failure instanceof Error ? failure.message : '模型加载失败'); setStatus('无法加载3D模型，保留原证据图') } })
    return () => {
      cancelled = true
      resetView.current = () => {}
      changeChannel.current = () => {}
      release(); background.dispose(); disposeObjectResources(scene); scene.clear(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    }
  }, [modelUrl, screenshot, initialChannel])
  const aspect = (screenshot.width ?? 1024) / (screenshot.height ?? 1024)
  return createPortal(<div className="evidence-viewer-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="evidence-viewer-dialog" role="dialog" aria-modal="true" aria-label={region + ' · 疑点定位3D查看器'}>
      <header><b>{region}</b><button type="button" autoFocus onClick={onClose}>关闭</button></header>
      <div className="evidence-viewer-toolbar">
        <label>显示通道 <select value={channel} onChange={(event) => { const value = event.target.value as Channel; setChannel(value); changeChannel.current(value) }}>
          {(Object.keys(channelLabels) as Channel[]).filter((key) => screenshot[key]).map((key) => <option key={key} value={key}>{channelLabels[key]}</option>)}
        </select></label>
        <button type="button" onClick={() => resetView.current()}>重新定位疑点</button>
      </div>
      <div className="evidence-viewer-panels">
        <figure><div className="evidence-viewer-frame" style={{ aspectRatio: aspect }}><img src={screenshot[channel]} alt={region + ' 原证据图'} /></div><figcaption>原证据截图</figcaption></figure>
        <figure><div className="evidence-viewer-frame" style={{ aspectRatio: aspect }} ref={host} /><figcaption>疑点定位 3D · {channelLabels[channel]}</figcaption></figure>
      </div>
      <p role="status">{status}</p>{error ? <p role="alert">{error}</p> : null}
    </section>
  </div>, document.body)
}

