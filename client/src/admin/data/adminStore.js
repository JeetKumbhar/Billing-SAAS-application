// Disposable browser-local Admin demo store, separate from the business demo store.
import { useSyncExternalStore } from 'react'
import { createAdminSeed } from './adminSeed.js'

export const ADMIN_STORAGE_KEY = 'retail-billing-admin-demo'
const VERSION = 1
const COLLECTIONS = ['plans', 'businesses', 'owners', 'subscriptions', 'usage', 'activity']

function read(storage) {
  try {
    const saved = JSON.parse(storage.getItem(ADMIN_STORAGE_KEY))
    const valid = saved?.version === VERSION && COLLECTIONS.every((key) => Array.isArray(saved.data?.[key]))
    return valid ? saved.data : null
  } catch {
    return null
  }
}

export function createAdminStore(storage, now = () => new Date()) {
  const listeners = new Set()
  const write = (data) => {
    try {
      storage.setItem(ADMIN_STORAGE_KEY, JSON.stringify({ version: VERSION, data }))
    } catch {
      // Storage full or blocked: keep working in memory.
    }
  }

  let data = read(storage)
  if (!data) {
    data = createAdminSeed(now())
    write(data)
  }
  const set = (next) => {
    data = next
    write(data)
    listeners.forEach((listener) => listener())
  }

  return {
    getData: () => data,
    update: (recipe) => set(recipe(data)),
    reset: () => set(createAdminSeed(now())),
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

export const adminStore = createAdminStore(browserStorage())

export function useAdminData() {
  return useSyncExternalStore(adminStore.subscribe, adminStore.getData, adminStore.getData)
}
