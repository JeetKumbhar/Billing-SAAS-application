import { describe, expect, it } from 'vitest'
import { activityActions, filterActivity, selectActivityRows } from './activityLog.js'
import { createAdminSeed } from './adminSeed.js'
import { changeBusinessStatus, createBusiness } from './businesses.js'
import { setOwnerStatus, transferOwnership } from './owners.js'
import { changePlan, extendExpiry } from './subscriptions.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)
const rows = selectActivityRows(data)
const count = (f) => filterActivity(rows, f).length

describe('activity page data', () => {
  it('lists newest first with business and owner names', () => {
    expect(rows.length).toBe(30)
    expect(rows[0].at >= rows[1].at).toBe(true)
    expect(rows.find((r) => r.businessId === 'BIZ-1001' && r.action === 'Business edited').ownerName).toBe('Rahul Patil')
  })

  it('filters by action, business, owner, date and search', () => {
    expect(count({ action: 'Business created' })).toBe(12)
    expect(count({ businessId: 'BIZ-1004' })).toBe(3)
    expect(count({ ownerId: 'OWN-1004' })).toBe(3)
    expect(count({ search: 'overdue' })).toBe(1)
    expect(count({ search: 'om traders' })).toBe(3)
    expect(count({ from: '2026-12-17' })).toBe(3)
    expect(count({ from: '2026-12-17', to: '2026-12-16' })).toBe(0)
    expect(count({ action: 'Plan changed', businessId: 'BIZ-1006' })).toBe(1)
    expect(activityActions(data).includes('Expiry extended')).toBe(true)
  })
})

describe('append-only log', () => {
  it('only ever adds entries; earlier entries never change', () => {
    let d = data
    const steps = [
      (x) => createBusiness(x, { name: 'Z Store', type: 'Hardware', phone: '9999912345', ownerName: 'Z Owner', ownerEmail: 'z@example.com', ownerMobile: '9999954321', planId: 'plan-starter', startDate: '2026-12-17', duration: 1, status: 'Active', subscriptionStatus: 'Trial' }, TODAY),
      (x) => changeBusinessStatus(x, 'BIZ-1001', 'suspend', 'Test', TODAY),
      (x) => setOwnerStatus(x, 'OWN-1002', 'Disabled', TODAY),
      (x) => transferOwnership(x, 'BIZ-1002', { mode: 'new', name: 'N O', email: 'no@example.com', mobile: '9999911111', reason: 'r', confirmed: true }, TODAY),
      (x) => changePlan(x, 'SUB-0001', 'plan-growth', TODAY),
      (x) => extendExpiry(x, 'SUB-0005', 1, TODAY),
    ]
    for (const step of steps) {
      const before = d.activity
      d = step(d).data
      expect(d.activity.length > before.length).toBe(true)
      expect(d.activity.slice(0, before.length)).toEqual(before)
    }
    expect(d.activity.length).toBe(30 + 2 + 1 + 1 + 1 + 1 + 1)
    expect(new Set(d.activity.map((a) => a.id)).size).toBe(d.activity.length)
  })
})
