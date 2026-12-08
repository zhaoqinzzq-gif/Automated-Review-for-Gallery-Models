import { Group, LoadingManager, ImageBitmapLoader, Texture, Loader } from 'three'
import { auditMaterialBytes, type MaterialResourceAudit } from './materialResourceAudit'
import { auditLoadedMaterialResources } from './materialResourceLoaded'
import type { Object3D, AnimationClip, SkinnedMesh } from 'three'
import { sourceSkinAuditPlugin } from './gltfSkinAudit.ts'
import { auditFbxSkinWeights } from './fbxSkinAudit.ts'
import { summarizeSkinWeights, type SkinWeightAudit, type RigInfo } from './skinWeightAudit.ts'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

function resourcePath(url: string) {
  const resolved = new URL(url, globalThis.location.href)
  return resolved.href.slice(0, resolved.href.lastIndexOf('/') + 1)
}

async function parseGltf(data: ArrayBuffer, url: string) {
  let skinAudit: SkinWeightAudit = summarizeSkinWeights('gltf_accessor', [], '未完成源权重检查')
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .register(sourceSkinAuditPlugin(audit => { skinAudit = audit }))
    .parseAsync(data, resourcePath(url))
  // Clips live on the GLTF result, not on its scene. Do not discard them.
  gltf.scene.animations = gltf.animations
  gltf.scene.userData.skinWeightAudit = skinAudit
  return gltf.scene
}

export function describeRig(root: Object3D, clips: AnimationClip[] = root.animations): RigInfo {
  let boneCount = 0, skinnedMeshCount = 0
  const joints = new Set<Object3D>()
  root.traverse(object => {
    if ('isBone' in object && object.isBone) boneCount++
    if ('isSkinnedMesh' in object && object.isSkinnedMesh) {
      skinnedMeshCount++
      for (const bone of (object as SkinnedMesh).skeleton?.bones ?? []) joints.add(bone)
    }
  })
  return { boneCount, boundJointCount: joints.size, skinnedMeshCount, animationCount: clips.length,
    clips: clips.map((clip,index) => ({ index, name: clip.name || `动作 ${index+1}`, duration: clip.duration, tracks: clip.tracks.length })) }
}

function orientModel(model: Object3D, url: string, source: MaterialResourceAudit) {
  const frontYaw = Number(new URL(url, globalThis.location.href).searchParams.get('frontYaw') || 0)
  const root = new Group()
  root.rotation.y = -(Number.isFinite(frontYaw) ? frontYaw : 0) * Math.PI / 180
  root.add(model)
  root.animations = [...model.animations]
  root.userData.rig = describeRig(model, root.animations)
  root.userData.skinWeightAudit = model.userData.skinWeightAudit ?? summarizeSkinWeights('unknown', [], '没有取得源权重数据')
  root.userData.materialResources = auditLoadedMaterialResources(model, source).audit
  root.updateMatrixWorld(true)
  return root
}

/** FBXLoader's default TextureLoader needs DOM images; worker textures keep the same flipY semantics. */
class WorkerTextureLoader extends Loader<Texture<ImageBitmap>> {
  override load(url: string, onLoad?: (texture: Texture<ImageBitmap>) => void, onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void): Texture<ImageBitmap> {
    const texture = new Texture<ImageBitmap>()
    new ImageBitmapLoader(this.manager).setPath(this.path).setRequestHeader(this.requestHeader)
      .setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      .load(url, image => { texture.image = image; texture.needsUpdate = true; onLoad?.(texture) }, onProgress, onError)
    return texture
  }
}

export async function loadModelAsset(url: string, onProgress?: (progress: number) => void) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Model request failed (${response.status})`)
  const total = Number(response.headers.get('content-length') ?? 0)
  let data: ArrayBuffer

  if (response.body && total > 0) {
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let loaded = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      chunks.push(value)
      loaded += value.byteLength
      onProgress?.(Math.min(95, Math.round(loaded / total * 95)))
    }
    const bytes = new Uint8Array(loaded)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    data = bytes.buffer
  } else {
    data = await response.arrayBuffer()
  }

  const header = new TextDecoder('ascii').decode(new Uint8Array(data, 0, Math.min(32, data.byteLength)))
  const materialResources = auditMaterialBytes(new Uint8Array(data))
  const asciiFbx = /(?:^; FBX|FBXHeaderExtension\s*:)/m.test(new TextDecoder().decode(new Uint8Array(data, 0, Math.min(2048, data.byteLength))))
  if (header.startsWith('Kaydara FBX Binary') || asciiFbx) {
    const manager = new LoadingManager()
    if (typeof document === 'undefined') manager.addHandler(/\.(?:png|jpe?g|webp|bmp|gif)$/i, new WorkerTextureLoader(manager))
    let pendingTextures = 0
    let loadedTextures = 0
    let resolveTextures: (() => void) | undefined
    const texturesReady = new Promise<void>((resolve) => { resolveTextures = resolve })
    const itemStart = manager.itemStart.bind(manager)
    const itemEnd = manager.itemEnd.bind(manager)
    manager.itemStart = (itemUrl) => {
      pendingTextures += 1
      itemStart(itemUrl)
    }
    manager.itemEnd = (itemUrl) => {
      loadedTextures += 1
      itemEnd(itemUrl)
      if (loadedTextures >= pendingTextures) resolveTextures?.()
    }
    const skinWeightAudit = auditFbxSkinWeights(new Uint8Array(data))
    // Three's FBX parser references only window.URL and viewport size; no DOM emulation.
    // Each worker has an isolated global scope, so this compatibility adapter cannot affect the viewer.
    if (typeof document === 'undefined' && typeof window === 'undefined') {
      Object.defineProperty(globalThis, 'window', { value: { URL: globalThis.URL, innerWidth: 720, innerHeight: 460 }, configurable: true })
    }
    const model = new FBXLoader(manager).parse(data, resourcePath(url))
    model.userData.skinWeightAudit = skinWeightAudit
    if (pendingTextures > loadedTextures) await texturesReady
    onProgress?.(100)
    return orientModel(model, url, materialResources)
  }
  if (header.startsWith('glTF') || header.trimStart().startsWith('{')) {
    const model = await parseGltf(data, url)
    onProgress?.(100)
    return orientModel(model, url, materialResources)
  }
  throw new Error(`Unsupported model content: ${header.replace(/[^ -~]/g, '.').slice(0, 24)}`)
}
