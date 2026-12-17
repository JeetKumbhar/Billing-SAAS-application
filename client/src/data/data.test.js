import { describe, expect, it } from 'vitest'
import { STATUS, paymentStatus } from '../lib/billing.js'
import { formatINR } from '../lib/money.js'
import { createSeed } from './seed.js'
import { selectBills, selectCustomerSummaries } from './selectors.js'
import { STORAGE_KEY, createDemoStore } from './store.js'

const TODAY = new Date(2026, 11, 17)
const fakeStorage = () => {
  const map = new Map()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) }
}
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
const rename = (data) => ({ ...data, business: { ...data.business, name: 'Changed' } })

describe('money and status', () => {
  it('uses Indian digit grouping', () => {
    expect(formatINR(12500000)).toBe('₹1,25,000')
    expect(formatINR(750)).toBe('₹7.50')
  })

  it('derives status from paid and total', () => {
    expect(paymentStatus(100, 0)).toBe(STATUS.DUE)
    expect(paymentStatus(100, 40)).toBe(STATUS.PARTIAL)
    expect(paymentStatus(100, 100)).toBe(STATUS.PAID)
  })
})

describe('seed data', () => {
  const data = createSeed(TODAY)
  const bills = selectBills(data)

  it('has the ST-0018 reference invoice', () => {
    const bill = bills.find((b) => b.number === 'ST-0018')
    expect(bill.customer.name).toBe('Rahul Patil')
    expect(bill.totalPaise).toBe(2750000)
    expect(bill.paidPaise).toBe(1500000)
    expect(bill.duePaise).toBe(1250000)
    expect(bill.status).toBe(STATUS.PARTIAL)
  })

  it('has valid references and unique bill numbers', () => {
    const ids = (rows) => new Set(rows.map((row) => row.id))
    expect(data.products.every((p) => ids(data.categories).has(p.categoryId))).toBe(true)
    expect(bills.every((b) => b.customer && b.items.every((i) => ids(data.products).has(i.productId)))).toBe(true)
    expect(new Set(bills.map((b) => b.number)).size).toBe(bills.length)
  })

  it('never over-collects and reconciles customers with bills and payments', () => {
    const customers = selectCustomerSummaries(data)
    expect(bills.every((b) => b.duePaise >= 0)).toBe(true)
    expect(sum(customers, 'totalPaise')).toBe(sum(bills, 'totalPaise'))
    expect(sum(customers, 'paidPaise')).toBe(sum(data.payments, 'amountPaise'))
  })
})

describe('demo store', () => {
  it('keeps changes across reloads without duplicating records', () => {
    const storage = fakeStorage()
    createDemoStore(storage, () => TODAY).update(rename)
    const reloaded = createDemoStore(storage, () => TODAY).getData()
    expect(reloaded.business.name).toBe('Changed')
    expect(reloaded.bills.length).toBe(30)
  })

  it('restores the seed on reset', () => {
    const store = createDemoStore(fakeStorage(), () => TODAY)
    store.update(rename)
    store.reset()
    expect(store.getData()).toEqual(createSeed(TODAY))
  })

  it('reseeds when saved data is corrupt, and works without storage', () => {
    const storage = fakeStorage()
    storage.setItem(STORAGE_KEY, '{broken')
    expect(createDemoStore(storage, () => TODAY).getData().bills.length).toBe(30)
    expect(createDemoStore(undefined, () => TODAY).getData().bills.length).toBe(30)
  })
})
