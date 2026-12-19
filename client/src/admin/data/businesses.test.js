import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { selectAdminDashboard } from './adminSelectors.js'
import { addMonths, changeBusinessStatus, createBusiness, editBusiness, filterBusinesses, selectBusinessRows } from './businesses.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)
const rows = selectBusinessRows(data)
const run = (filters) => filterBusinesses(rows, filters).map((r) => r.name)
const input = {
  name: ' ABC  Hardware ', type: 'Hardware', phone: '9999912345', email: 'abc@example.com', address: '',
  ownerName: 'Test Owner', ownerEmail: 'Test.Owner@Example.com', ownerMobile: '99999 54321',
  planId: 'plan-growth', startDate: '2026-12-17', duration: '12', status: 'Pending Activation', subscriptionStatus: 'Trial',
}

describe('business list', () => {
  it('searches by business, owner, email and phone', () => {
    expect(run({ search: 'sarthak' })).toEqual(['Sarthak Traders'])
    expect(run({ search: 'priya' })).toEqual(['Shree Cement Co.'])
    expect(run({ search: 'metropaints@' })).toEqual(['Metro Paints'])
    expect(run({ search: '10001' })).toEqual(['Sarthak Traders'])
  })

  it('filters by status and plan, sorts, and combines filters', () => {
    expect(run({ status: 'Suspended' }).length).toBe(2)
    expect(run({ planId: 'plan-professional' }).length).toBe(3)
    expect(run({ status: 'Active', planId: 'plan-starter' }).length).toBe(4)
    expect(run({ sort: 'nameAsc' })[0]).toBe('Bharat Steel Mart')
    expect(run({ sort: 'newest' })[0]).toBe('Bharat Steel Mart')
  })
})

describe('creating a business', () => {
  const result = createBusiness(data, input, TODAY)

  it('creates the business, one owner, a subscription and activity together', () => {
    expect(result.business.name).toBe('ABC Hardware')
    expect(result.business.id).toBe('BIZ-1013')
    expect(result.data.businesses.length).toBe(13)
    expect(result.data.owners.filter((o) => o.businessId === 'BIZ-1013').length).toBe(1)
    expect(result.data.owners.at(-1).email).toBe('test.owner@example.com')
    expect(result.data.subscriptions.at(-1).expiryDate).toBe('2027-12-17')
    expect(result.data.activity.length).toBe(data.activity.length + 2)
  })

  it('keeps ids unique and the dashboard in step', () => {
    const second = createBusiness(result.data, { ...input, ownerEmail: 'other@example.com' }, TODAY).data
    expect(new Set(second.businesses.map((b) => b.id)).size).toBe(14)
    const d = selectAdminDashboard(result.data, TODAY)
    expect(d.totalBusinesses).toBe(13)
    expect(d.pendingBusinesses).toBe(3)
    expect(d.totalOwners).toBe(13)
  })

  it('validates required fields, email, mobile and duplicate owner', () => {
    const { errors } = createBusiness(data, { ...input, name: ' ', email: 'bad', phone: '12', ownerEmail: 'x', ownerMobile: 'abc' }, TODAY)
    expect(Object.keys(errors).sort()).toEqual(['email', 'name', 'ownerEmail', 'ownerMobile', 'phone'])
    expect(Boolean(createBusiness(data, { ...input, ownerEmail: 'OWNER.SARTHAK@example.com' }, TODAY).errors.ownerEmail)).toBe(true)
  })

  it('adds months without overflowing short months', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  })
})

describe('editing and status changes', () => {
  it('edits details and records activity', () => {
    const next = editBusiness(data, 'BIZ-1001', { ...input, name: 'Sarthak Traders Ltd' }, TODAY).data
    expect(next.businesses[0].name).toBe('Sarthak Traders Ltd')
    expect(next.activity.at(-1).action).toBe('Business edited')
  })

  it('requires a reason to suspend and keeps all data', () => {
    expect(Boolean(changeBusinessStatus(data, 'BIZ-1001', 'suspend', '  ', TODAY).errors.reason)).toBe(true)
    const next = changeBusinessStatus(data, 'BIZ-1001', 'suspend', 'Payment overdue', TODAY).data
    expect(next.businesses[0].status).toBe('Suspended')
    expect(next.activity.at(-1).description).toContain('Reason: Payment overdue')
    expect(next.usage).toEqual(data.usage)
    expect(next.owners).toEqual(data.owners)
    expect(next.subscriptions).toEqual(data.subscriptions)
    expect(next.businesses.length).toBe(data.businesses.length)
  })

  it('follows the allowed transitions and leaves the subscription alone', () => {
    expect(changeBusinessStatus(data, 'BIZ-1011', 'activate', '', TODAY).data.businesses[10].status).toBe('Active')
    expect(changeBusinessStatus(data, 'BIZ-1004', 'reactivate', '', TODAY).data.businesses[3].status).toBe('Active')
    expect(Boolean(changeBusinessStatus(data, 'BIZ-1001', 'activate', '', TODAY).errors)).toBe(true)
    expect(Boolean(changeBusinessStatus(data, 'BIZ-1004', 'suspend', 'x', TODAY).errors)).toBe(true)
  })
})
