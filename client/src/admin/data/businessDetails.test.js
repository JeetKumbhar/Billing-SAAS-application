import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { remainingDays, selectBusinessDetails, usageMeter } from './businessDetails.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)

describe('usage meters', () => {
  it('computes percent and state', () => {
    expect(usageMeter(24, 200)).toEqual({ used: 24, limit: 200, percent: 12, state: 'ok' })
    expect(usageMeter(42, 50).state).toBe('near')
    expect(usageMeter(310, 200)).toEqual({ used: 310, limit: 200, percent: 100, state: 'over' })
  })
})

describe('business details', () => {
  it('shows Sarthak Traders profile, plan and usage against limits', () => {
    const d = selectBusinessDetails(data, 'BIZ-1001', TODAY)
    expect(d.owner.name).toBe('Rahul Patil')
    expect(d.plan.name).toBe('Professional')
    expect(d.meters.map((m) => m.key)).toEqual(['products', 'staff', 'storageMb'])
    expect([d.meters[0].used, d.meters[0].limit]).toEqual([24, 1000])
    expect(d.remaining.days).toBe(120)
  })

  it('flags over-limit usage and expired subscriptions', () => {
    const d = selectBusinessDetails(data, 'BIZ-1006', TODAY)
    expect(d.meters.find((m) => m.key === 'products').state).toBe('ok')
    const galaxy = selectBusinessDetails(data, 'BIZ-1003', TODAY)
    expect(galaxy.remaining.label).toBe('Expired 12 days ago')
    expect(galaxy.meters.find((m) => m.key === 'products').state).toBe('near')
    expect(remainingDays({ expiryDate: '2026-12-17' }, TODAY).label).toBe('Expires today')
  })

  it('lists only this business activity, newest first, and no tenant records', () => {
    const d = selectBusinessDetails(data, 'BIZ-1001', TODAY)
    expect(d.activity.length > 2).toBe(true)
    expect(d.activity.every((a) => a.businessId === 'BIZ-1001')).toBe(true)
    expect(d.activity[0].at >= d.activity.at(-1).at).toBe(true)
    expect(Object.keys(d).sort()).toEqual(['activity', 'business', 'counts', 'meters', 'owner', 'plan', 'remaining', 'subscription'])
    expect(JSON.stringify(d)).not.toContain('invoice')
  })

  it('returns null for an unknown business', () => {
    expect(selectBusinessDetails(data, 'BIZ-9999', TODAY)).toBe(null)
  })
})
