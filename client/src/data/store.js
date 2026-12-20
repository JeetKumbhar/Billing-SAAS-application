// Disposable browser-local demo store. This is not production storage.
import { useSyncExternalStore } from 'react'
import { imageStore } from '../features/products/imageStore.js'
import { createSeed } from './seed.js'

export const STORAGE_KEY = 'retail-billing-demo'
const VERSION = 1
const COLLECTIONS = ['users', 'categories', 'products', 'customers', 'bills', 'payments', 'reminders']

function read(storage) {
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY))
    const valid = saved?.version === VERSION && saved.data.business && COLLECTIONS.every((key) => Array.isArray(saved.data[key]))
    return valid ? saved.data : null
  } catch {
    return null
  }
}

// onReset runs after Reset Demo Data, so files the user uploaded in this browser are cleared with the data.
export function createDemoStore(storage, now = () => new Date(), onReset = () => {}) {
  const listeners = new Set()

  const write = (data) => {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, data }))
    } catch {
      // Storage full or blocked: keep working in memory.
    }
  }

  let data = read(storage)
  if (!data) {
    data = createSeed(now())
    write(data)
  }

  const set = (next) => {
    data = next
    write(data)
    listeners.forEach((listener) => listener())
  }

  return {
    getData: () => data,
    // recipe receives the current data and must return a new object, not mutate it.
    update: (recipe) => set(recipe(data)),
    reset: () => {
      set(createSeed(now()))
      onReset()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function browserStorage() {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export const demoStore = createDemoStore(browserStorage(), undefined, () => imageStore.clear())

export function useDemoData() {
  return useSyncExternalStore(demoStore.subscribe, demoStore.getData, demoStore.getData)
}
