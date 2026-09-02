import { LoadingManager } from 'three'
import type { Object3D } from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

function resourcePath(url: string) {
  const resolved = new URL(url, window.location.href)
  return resolved.href.slice(0, resolved.href.lastIndexOf('/') + 1)
}

function parseGltf(data: ArrayBuffer, url: string) {
  return new Promise<Object3D>((resolve, reject) => {
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(data, resourcePath(url), (gltf) => resolve(gltf.scene), reject)
  })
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
  if (header.startsWith('Kaydara FBX Binary')) {
    const manager = new LoadingManager()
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
    const model = new FBXLoader(manager).parse(data, resourcePath(url))
    if (pendingTextures > loadedTextures) await texturesReady
    onProgress?.(100)
    return model
  }
  if (header.startsWith('glTF') || header.trimStart().startsWith('{')) {
    const model = await parseGltf(data, url)
    onProgress?.(100)
    return model
  }
  throw new Error(`Unsupported model content: ${header.replace(/[^ -~]/g, '.').slice(0, 24)}`)
}
