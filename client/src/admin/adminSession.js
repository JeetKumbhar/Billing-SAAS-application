// Demo-only admin "session". There is no real authentication here, and hiding a route
// is not security: production authorization belongs to the backend stage.
import { useSyncExternalStore } from 'react'

const KEY = 'retail-billing-admin-demo-session'
const listeners = new Set()

function storage() {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}

let signedIn = storage()?.getItem(KEY) === '1'

function set(value) {
  signedIn = value
  try {
    if (value) storage()?.setItem(KEY, '1')
    else storage()?.removeItem(KEY)
  } catch {
    // Storage blocked: the in-memory flag still works for this tab.
  }
  listeners.forEach((listener) => listener())
}

export const signInAdminDemo = () => set(true)
export const signOutAdminDemo = () => set(false)

export function useAdminSession() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => signedIn,
    () => signedIn,
  )
}
