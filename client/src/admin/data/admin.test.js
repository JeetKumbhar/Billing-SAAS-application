import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { ADMIN_STORAGE_KEY, createAdminStore } from './adminStore.js'
import { selectAdminDashboard, selectNotifications, timeAgo } from './adminSelectors.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)
const fakeStorage = () => {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
}
const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0)

describe('admin seed', () => {
  it('has the required volume and includes Sarthak Traders', () => {
    expect(data.businesses.length >= 12).toBe(true)
    expect(data.activity.length >= 15).toBe(true)
    expect(data.plans.map((p) => p.name)).toEqual(['Starter', 'Growth', 'Professional'])
    expect(data.businesses.some((b) => b.name === 'Sarthak Traders')).toBe(true)
  })

  it('keeps exactly one owner and one subscription per business, with unique ids', () => {
    expect(new Set(data.businesses.map((b) => b.id)).size).toBe(data.businesses.length)
    data.businesses.forEach((b) => {
      expect(data.owners.filter((o) => o.businessId === b.id).length).toBe(1)
      expect(data.owners.find((o) => o.businessId === b.id).id).toBe(b.ownerId)
      expect(data.subscriptions.filter((s) => s.businessId === b.id).length).toBe(1)
      expect(data.usage.filter((u) => u.businessId === b.id).length).toBe(1)
    })
  })

  it('keeps business and subscription statuses independent in the seed', () => {
    const subOf = (b) => data.subscriptions.find((s) => s.businessId === b.id).status
    expect(data.businesses.some((b) => b.status === 'Active' && subOf(b) === 'Expired')).toBe(true)
    expect(data.businesses.some((b) => b.status === 'Suspended' && subOf(b) === 'Active')).toBe(true)
  })
})

describe('admin dashboard', () => {
  const d = selectAdminDashboard(data, TODAY)

  it('reconciles every figure with the source records', () => {
    expect(d.activeBusinesses + d.suspendedBusinesses + d.pendingBusinesses).toBe(d.totalBusinesses)
    expect(d.totalOwners).toBe(d.totalBusinesses)
    expect(sum(d.distribution, 'count')).toBe(data.subscriptions.length)
    expect(sum(d.growth, 'count')).toBe(d.totalBusinesses)
    expect(d.growth.length).toBe(6)
  })

  it('lists newest businesses and newest activity first', () => {
    expect(d.recentBusinesses[0].name).toBe('Bharat Steel Mart')
    expect(d.recentBusinesses[0].ownerName).toBe('Imran Qureshi')
    expect(d.recentBusinesses[0].planName).toBe('Professional')
    const times = d.recentActivity.map((a) => a.at)
    expect(times).toEqual([...times].sort().reverse())
  })

  it('raises alerts for expiring, expired and pending businesses', () => {
    const kinds = (list) => list.reduce((acc, a) => ({ ...acc, [a.kind]: (acc[a.kind] ?? 0) + 1 }), {})
    expect(kinds(selectNotifications(data, TODAY))).toEqual({ expired: 2, expiring: 3, pending: 2 })
    expect(d.notifications.length).toBe(7)
  })

  it('formats relative times', () => {
    expect(timeAgo(new Date(TODAY - 5 * 3600000).toISOString(), TODAY)).toBe('5 hours ago')
    expect(timeAgo(new Date(TODAY - 86400000).toISOString(), TODAY)).toBe('1 day ago')
  })
})

describe('admin store', () => {
  it('persists changes, resets to the seed, and survives corrupt storage', () => {
    const storage = fakeStorage()
    const store = createAdminStore(storage, () => TODAY)
    store.update((current) => ({ ...current, businesses: current.businesses.slice(1) }))
    expect(createAdminStore(storage, () => TODAY).getData().businesses.length).toBe(11)
    store.reset()
    expect(store.getData()).toEqual(createAdminSeed(TODAY))
    storage.setItem(ADMIN_STORAGE_KEY, '{broken')
    expect(createAdminStore(storage, () => TODAY).getData().businesses.length).toBe(12)
    expect(createAdminStore(undefined, () => TODAY).getData().businesses.length).toBe(12)
  })
})
