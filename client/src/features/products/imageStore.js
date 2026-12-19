// Browser-local storage for product image files in this demo. Files go to IndexedDB, not localStorage,
// so large images never end up as base64 text. If IndexedDB is unavailable, files are kept in memory for the session.
const DB_NAME = 'retail-billing-demo-images'
const STORE = 'images'

export function createImageStore(factory = globalThis.indexedDB) {
  const memory = new Map()
  let opened = null

  const open = () => {
    if (!factory) return Promise.resolve(null)
    opened ??= new Promise((resolve) => {
      try {
        const request = factory.open(DB_NAME, 1)
        request.onupgradeneeded = () => request.result.createObjectStore(STORE)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        request.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    return opened
  }

  const run = async (mode, action) => {
    const db = await open()
    if (!db) return undefined
    return new Promise((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  return {
    async put(key, blob) {
      memory.set(key, blob)
      await run('readwrite', (store) => store.put(blob, key)).catch(() => {})
    },
    async get(key) {
      const saved = await run('readonly', (store) => store.get(key)).catch(() => undefined)
      return saved ?? memory.get(key) ?? null
    },
    async remove(key) {
      memory.delete(key)
      await run('readwrite', (store) => store.delete(key)).catch(() => {})
    },
    async clear() {
      memory.clear()
      await run('readwrite', (store) => store.clear()).catch(() => {})
    },
  }
}

export const imageStore = createImageStore()
