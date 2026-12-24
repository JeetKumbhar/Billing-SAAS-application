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

// Demo data saved before product images existed has no `image` field at all. Give those products their
// bundled demo image. A product that was deliberately set to no image holds null, so it is left alone.
export function addMissingSeedImages(data, today) {
  if (data.products.every((p) => p.image !== undefined)) return data
  const seeded = new Map(createSeed(today).products.map((p) => [p.id, p.image]))
  return { ...data, products: data.products.map((p) => (p.image === undefined ? { ...p, image: seeded.get(p.id) ?? null } : p)) }
}

// Demo data saved before inventory existed has no stock fields or movement history. Seeded products get their
// seeded stock and history; anything the user added since starts at 0 with no history.
export function addMissingStock(data, today) {
  if (data.stockMovements && data.products.every((p) => p.stockQty !== undefined)) return data
  const seed = createSeed(today)
  const seeded = new Map(seed.products.map((p) => [p.id, p]))
  const products = data.products.map((p) => (p.stockQty !== undefined ? p : { ...p, stockQty: seeded.get(p.id)?.stockQty ?? 0, lowStockThreshold: seeded.get(p.id)?.lowStockThreshold ?? 0 }))
  const known = new Set(products.map((p) => p.id))
  const stockMovements = data.stockMovements ?? seed.stockMovements.filter((m) => known.has(m.productId))
  return { ...data, products, stockMovements }
}

// Demo data saved before GST support has no GST profile, product tax fields or customer GST details.
export function addMissingGst(data, today) {
  const needsProfile = !data.business.gst
  const needsProducts = data.products.some((p) => p.gstRate === undefined)
  const needsCustomers = data.customers.some((c) => c.gstin === undefined)
  if (!needsProfile && !needsProducts && !needsCustomers) return data
  const seed = createSeed(today)
  const prd = new Map(seed.products.map((p) => [p.id, p]))
  const cus = new Map(seed.customers.map((c) => [c.id, c]))
  return {
    ...data,
    business: needsProfile ? { ...data.business, gst: seed.business.gst } : data.business,
    products: data.products.map((p) => (p.gstRate === undefined ? { ...p, hsn: prd.get(p.id)?.hsn ?? '', gstRate: prd.get(p.id)?.gstRate ?? null } : p)),
    customers: data.customers.map((c) => (c.gstin === undefined ? { ...c, billingAddress: '', gstin: cus.get(c.id)?.gstin ?? '', stateCode: cus.get(c.id)?.stateCode ?? '' } : c)),
  }
}

// Demo data saved before simulated invoice delivery has no message events and the setting is off.
export function addMissingMessageEvents(data) {
  if (data.messageEvents && data.business.autoInvoiceDemo !== undefined) return data
  return { ...data, messageEvents: data.messageEvents ?? [], business: { ...data.business, autoInvoiceDemo: data.business.autoInvoiceDemo ?? false } }
}

// Demo data saved before the offline-style invoice has no proprietor, PAN, bank or terms fields.
const INVOICE_FIELDS = ['proprietor', 'invocation', 'invoiceTagline', 'pan', 'bankName', 'bankAccount', 'bankIfsc', 'paymentTerms', 'lateInterestClause']
export function addMissingInvoiceFields(data, today = new Date()) {
  if (INVOICE_FIELDS.every((key) => data.business[key] !== undefined)) return data
  const seed = createSeed(today).business
  const added = Object.fromEntries(INVOICE_FIELDS.filter((key) => data.business[key] === undefined).map((key) => [key, seed[key]]))
  return { ...data, business: { ...data.business, ...added } }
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
  if (data) {
    const upgraded = addMissingInvoiceFields(addMissingMessageEvents(addMissingGst(addMissingStock(addMissingSeedImages(data, now()), now()), now())))
    if (upgraded !== data) {
      data = upgraded
      write(data)
    }
  } else {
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
