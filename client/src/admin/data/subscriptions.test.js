import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { selectAdminDashboard } from './adminSelectors.js'
import { availableActions, changePlan, changeSubscriptionStatus, extendExpiry, filterSubscriptions, limitWarnings, planCards, selectSubscriptionRows } from './subscriptions.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)
const rows = selectSubscriptionRows(data, TODAY)
const run = (f) => filterSubscriptions(rows, f).map((r) => r.businessName)

describe('subscription list', () => {
  it('lists, filters and sorts by expiry', () => {
    expect(rows.length).toBe(12)
    expect(run({ status: 'Expired' }).sort()).toEqual(['Galaxy Hardware', 'Sai Pipes and Fittings'])
    expect(run({ search: 'sarthak' })).toEqual(['Sarthak Traders'])
    expect(run({ planId: 'plan-professional' }).length).toBe(3)
    expect(run({})[0]).toBe('Galaxy Hardware')
    expect(planCards(data).map((p) => p.businessCount)).toEqual([5, 4, 3])
    expect(rows.find((r) => r.id === 'SUB-0001').ownerName).toBe('Rahul Patil')
  })
})

describe('plan changes', () => {
  it('changes the plan and logs old and new plan, leaving status and expiry', () => {
    const next = changePlan(data, 'SUB-0001', 'plan-growth', TODAY).data
    expect(next.subscriptions[0].planId).toBe('plan-growth')
    expect(next.subscriptions[0].status).toBe('Active')
    expect(next.subscriptions[0].expiryDate).toBe(data.subscriptions[0].expiryDate)
    expect(next.activity.at(-1).description).toBe('Changed plan for Sarthak Traders: Professional to Growth')
    expect(Boolean(changePlan(data, 'SUB-0001', 'plan-professional', TODAY).errors)).toBe(true)
  })

  it('warns when usage exceeds the new plan', () => {
    expect(limitWarnings(data, 'BIZ-1006', 'plan-starter').length).toBe(3)
    expect(limitWarnings(data, 'BIZ-1001', 'plan-starter')).toEqual(['Staff accounts: using 2, Starter allows 1'])
    expect(limitWarnings(data, 'BIZ-1001', 'plan-growth')).toEqual([])
  })
})

describe('extending expiry', () => {
  it('extends from the current expiry when still valid', () => {
    expect(extendExpiry(data, 'SUB-0005', 3, TODAY).data.subscriptions[4].expiryDate).toBe('2027-03-26')
  })
  it('extends from today when already expired, without changing status', () => {
    const next = extendExpiry(data, 'SUB-0003', 1, TODAY).data
    expect(next.subscriptions[2].expiryDate).toBe('2027-01-17')
    expect(next.subscriptions[2].status).toBe('Expired')
    expect(next.activity.at(-1).action).toBe('Expiry extended')
    expect(Boolean(extendExpiry(data, 'SUB-0003', 2, TODAY).errors)).toBe(true)
  })
})

describe('subscription status', () => {
  it('follows allowed transitions and is independent of business status', () => {
    expect(availableActions('Expired')).toEqual(['activate'])
    expect(availableActions('Active')).toEqual(['suspend', 'expire'])
    const next = changeSubscriptionStatus(data, 'SUB-0003', 'activate', '', TODAY).data
    expect(next.subscriptions[2].status).toBe('Active')
    expect(next.businesses).toEqual(data.businesses)
    expect(selectAdminDashboard(next, TODAY).totalBusinesses).toBe(12)
    expect(Boolean(changeSubscriptionStatus(data, 'SUB-0001', 'activate', '', TODAY).errors)).toBe(true)
  })
  it('requires a reason to suspend, and logs expire', () => {
    expect(Boolean(changeSubscriptionStatus(data, 'SUB-0001', 'suspend', ' ', TODAY).errors.reason)).toBe(true)
    expect(changeSubscriptionStatus(data, 'SUB-0001', 'suspend', 'Chargeback', TODAY).data.activity.at(-1).description).toContain('Reason: Chargeback')
    expect(changeSubscriptionStatus(data, 'SUB-0001', 'expire', '', TODAY).data.activity.at(-1).action).toBe('Subscription marked expired')
  })
})
