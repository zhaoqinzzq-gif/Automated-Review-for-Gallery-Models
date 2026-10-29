import { calibratedModelUrl } from './viewCalibration'

type ThumbnailModel = { modelUrl: string; fileName?: string; fileSize?: number; updatedAt?: string; frontYaw?: number }
type ThumbnailRecord = { key: string; image: string; createdAt: number }
const memory = new Map<string, string>()
const memoryLimit = 160
const storageLimit = 240
const storeName = 'thumbnails'
let database: Promise<IDBDatabase | null> | undefined

// LOCAL numbers change when files are imported. Cache the actual file revision and orientation.
export function modelThumbnailIdentity(model: ThumbnailModel) {
  const url = calibratedModelUrl(model.modelUrl, model.frontYaw ?? 0)
  return { url, key: JSON.stringify(['model-thumbnail-v1', model.fileName ?? '', url, model.fileSize ?? null, model.updatedAt ?? null]) }
}

function keepInMemory(key: string, image: string) {
  memory.delete(key)
  memory.set(key, image)
  while (memory.size > memoryLimit) memory.delete(memory.keys().next().value!)
}

function openDatabase() {
  if (database) return database
  database = new Promise<IDBDatabase | null>(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return }
    let finished = false
    const finish = (db: IDBDatabase | null) => {
      if (finished) { db?.close(); return }
      finished = true
      clearTimeout(timeout)
      resolve(db)
    }
    // A blocked/private storage area must not hold up model navigation or preview generation.
    const timeout = setTimeout(() => finish(null), 800)
    try {
      const request = indexedDB.open('gen3d-model-thumbnails', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(storeName, { keyPath: 'key' })
        store.createIndex('createdAt', 'createdAt')
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); database = undefined }
        finish(db)
      }
      request.onerror = () => finish(null)
      request.onblocked = () => finish(null)
    } catch { finish(null) }
  })
  return database
}

export async function readModelThumbnail(key: string): Promise<string | undefined> {
  const cached = memory.get(key)
  if (cached) return cached
  const db = await openDatabase()
  if (!db) return undefined
  return new Promise(resolve => {
    try {
      const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(key)
      request.onsuccess = () => {
        const record = request.result as ThumbnailRecord | undefined
        if (record?.key === key && typeof record.image === 'string' && record.image.startsWith('data:image/jpeg;base64,')) {
          keepInMemory(key, record.image)
          resolve(record.image)
        } else resolve(undefined)
      }
      request.onerror = () => resolve(undefined)
    } catch { resolve(undefined) }
  })
}

export async function saveModelThumbnail(key: string, image: string) {
  keepInMemory(key, image)
  const db = await openDatabase()
  if (!db) return
  try {
    const transaction = db.transaction(storeName, 'readwrite')
    const store = transaction.objectStore(storeName)
    store.put({ key, image, createdAt: Date.now() } satisfies ThumbnailRecord)
    let retained = 0
    const cursor = store.index('createdAt').openCursor(null, 'prev')
    cursor.onsuccess = () => {
      const entry = cursor.result
      if (!entry) return
      if (++retained > storageLimit) entry.delete()
      entry.continue()
    }
    // Quota/storage failures only disable persistence; the current image remains usable.
    transaction.onerror = event => event.preventDefault()
  } catch { /* Best-effort browser cache. */ }
}

export async function forgetModelThumbnail(key: string) {
  memory.delete(key)
  const db = await openDatabase()
  if (!db) return
  try {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).delete(key)
    transaction.onerror = event => event.preventDefault()
  } catch { /* Missing cache does not affect the model. */ }
}
