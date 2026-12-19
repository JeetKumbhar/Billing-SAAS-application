import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { createAdminStore } from './adminStore.js'
import { changeBusinessStatus, createBusiness, editBusiness } from './businesses.js'
import { checkConsistency } from './consistency.js'
import { editOwner, setOwnerStatus, transferOwnership } from './owners.js'
import { changePlan, changeSubscriptionStatus, extendExpiry } from './subscriptions.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const failed = (d) => checkConsistency(d).filter((c) => !c.ok).map((c) => c.label)
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }

describe('admin data consistency', () => {
  it('the seed passes every check', () => {
    expect(failed(createAdminSeed(TODAY))).toEqual([])
  })

  it('stays consistent after any mix of changes', () => {
    let d = createAdminSeed(TODAY)
    const steps = [
      (x) => createBusiness(x, { name: 'Z Store', type: 'Hardware', phone: '9999912345', ownerName: 'Z', ownerEmail: 'z@example.com', ownerMobile: '9999954321', planId: 'plan-growth', startDate: '2026-12-17', duration: 6, status: 'Active', subscriptionStatus: 'Active' }, TODAY),
      (x) => editBusiness(x, 'BIZ-1013', { name: 'Z Store 2', type: 'Hardware', phone: '9999912345' }, TODAY),
      (x) => transferOwnership(x, 'BIZ-1013', { mode: 'new', name: 'Y', email: 'y@example.com', mobile: '9999911111', reason: 'r', confirmed: true }, TODAY),
      (x) => transferOwnership(x, 'BIZ-1013', { mode: 'existing', ownerId: 'OWN-1013', reason: 'back', confirmed: true }, TODAY),
      (x) => editOwner(x, 'OWN-1002', { name: 'Priya S', email: 'priya@example.com', mobile: '9999900000' }, TODAY),
      (x) => setOwnerStatus(x, 'OWN-1013', 'Disabled', TODAY),
      (x) => changeBusinessStatus(x, 'BIZ-1001', 'suspend', 'x', TODAY),
      (x) => changePlan(x, 'SUB-0013', 'plan-starter', TODAY),
      (x) => extendExpiry(x, 'SUB-0013', 12, TODAY),
      (x) => changeSubscriptionStatus(x, 'SUB-0013', 'expire', '', TODAY),
    ]
    steps.forEach((step, i) => {
      const result = step(d)
      expect(result.errors === undefined).toBe(true)
      d = result.data
      expect(failed(d)).toEqual([])
    })
  })

  it('detects broken data', () => {
    const d = createAdminSeed(TODAY)
    expect(failed({ ...d, owners: d.owners.slice(1) }).length > 0).toBe(true)
    expect(failed({ ...d, subscriptions: [...d.subscriptions, d.subscriptions[0]] }).length > 0).toBe(true)
  })
})

describe('reset', () => {
  it('restores the seed and notifies subscribers', () => {
    const store = createAdminStore(memory(), () => TODAY)
    let calls = 0
    store.subscribe(() => calls++)
    store.update((d) => changeBusinessStatus(d, 'BIZ-1001', 'suspend', 'x', TODAY).data)
    expect(store.getData().activity.length).toBe(31)
    store.reset()
    expect(store.getData()).toEqual(createAdminSeed(TODAY))
    expect(calls).toBe(2)
  })
})
