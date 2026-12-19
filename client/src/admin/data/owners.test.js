import { describe, expect, it } from 'vitest'
import { createAdminSeed } from './adminSeed.js'
import { selectAdminDashboard } from './adminSelectors.js'
import { editOwner, filterOwners, selectOwnerRows, setOwnerStatus, transferOwnership } from './owners.js'

const TODAY = new Date(2026, 11, 17, 12, 0)
const data = createAdminSeed(TODAY)
const run = (f) => filterOwners(selectOwnerRows(data), f).map((r) => r.name)
const primaries = (d) => d.businesses.map((b) => d.owners.filter((o) => o.businessId === b.id && o.id === b.ownerId).length)
const NEW = { mode: 'new', name: 'Asha Rao', email: 'Asha@Example.com', mobile: '99999 11111', reason: 'Owner retired', confirmed: true }

describe('owner list', () => {
  it('marks one primary owner per business and filters', () => {
    const rows = selectOwnerRows(data)
    expect(rows.filter((r) => r.role === 'Primary').length).toBe(12)
    expect(run({ search: 'sarthak' })).toEqual(['Rahul Patil'])
    expect(run({ search: 'neha patel' })).toEqual(['Neha Patel'])
    expect(run({ status: 'Disabled' })).toEqual(['Sneha Gupta'])
    expect(run({ role: 'Secondary' })).toEqual([])
    expect(run({ search: '20003' })).toEqual(['Rakesh Yadav'])
  })
})

describe('edit and enable or disable', () => {
  it('edits contact details with unique email and logs it', () => {
    const next = editOwner(data, 'OWN-1001', { name: 'Rahul P', email: 'rahul@example.com', mobile: '9999900000' }, TODAY).data
    expect(next.owners[0].name).toBe('Rahul P')
    expect(next.activity.at(-1).action).toBe('Owner edited')
    expect(Boolean(editOwner(data, 'OWN-1001', { name: 'x', email: 'owner.omtraders@example.com', mobile: '9999900000' }, TODAY).errors.email)).toBe(true)
    expect(Object.keys(editOwner(data, 'OWN-1001', { name: '', email: 'bad', mobile: '1' }, TODAY).errors).length).toBe(3)
  })

  it('disables and enables, changing nothing else', () => {
    const off = setOwnerStatus(data, 'OWN-1001', 'Disabled', TODAY).data
    expect(off.owners[0].status).toBe('Disabled')
    expect(off.businesses).toEqual(data.businesses)
    expect(off.activity.at(-1).action).toBe('Owner disabled')
    expect(setOwnerStatus(off, 'OWN-1001', 'Active', TODAY).data.activity.at(-1).action).toBe('Owner enabled')
    expect(Boolean(setOwnerStatus(data, 'OWN-1001', 'Active', TODAY).errors)).toBe(true)
  })
})

describe('transfer ownership', () => {
  const result = transferOwnership(data, 'BIZ-1001', NEW, TODAY)

  it('makes the new owner primary, keeps the old owner as secondary, one primary only', () => {
    expect(result.data.owners.length).toBe(13)
    expect(result.data.businesses[0].ownerId).toBe('OWN-1013')
    expect(primaries(result.data).every((n) => n === 1)).toBe(true)
    const rows = selectOwnerRows(result.data)
    expect(rows.find((r) => r.id === 'OWN-1001').role).toBe('Secondary')
    expect(rows.find((r) => r.id === 'OWN-1013').email).toBe('asha@example.com')
    expect(selectAdminDashboard(result.data, TODAY).totalOwners).toBe(13)
  })

  it('writes an audit entry with the reason', () => {
    const entry = result.data.activity.at(-1)
    expect(entry.action).toBe('Ownership transferred')
    expect(entry.description).toContain('from Rahul Patil to Asha Rao. Reason: Owner retired')
  })

  it('can promote an existing secondary owner', () => {
    const back = transferOwnership(result.data, 'BIZ-1001', { mode: 'existing', ownerId: 'OWN-1001', reason: 'Returned', confirmed: true }, TODAY)
    expect(back.data.businesses[0].ownerId).toBe('OWN-1001')
    expect(primaries(back.data).every((n) => n === 1)).toBe(true)
  })

  it('requires reason and confirmation and rejects bad targets', () => {
    expect(Object.keys(transferOwnership(data, 'BIZ-1001', { ...NEW, reason: ' ', confirmed: false }, TODAY).errors).sort()).toEqual(['confirmed', 'reason'])
    expect(Boolean(transferOwnership(data, 'BIZ-1001', { mode: 'existing', ownerId: 'OWN-1001', reason: 'x', confirmed: true }, TODAY).errors.ownerId)).toBe(true)
    expect(Boolean(transferOwnership(data, 'BIZ-1001', { mode: 'existing', ownerId: 'OWN-1002', reason: 'x', confirmed: true }, TODAY).errors.ownerId)).toBe(true)
    expect(Boolean(transferOwnership(data, 'BIZ-1001', { ...NEW, email: 'owner.omtraders@example.com' }, TODAY).errors.email)).toBe(true)
    expect(data.owners.length).toBe(12)
  })
})
