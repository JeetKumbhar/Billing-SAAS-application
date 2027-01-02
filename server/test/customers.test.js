import mongoose from 'mongoose'
import { Query } from 'mingo'
import { describe, expect, it } from 'vitest'
import { gstinError } from '../src/lib/gst.js'
import { normalizeMobile } from '../src/lib/phone.js'
import { tenantFilter } from '../src/lib/tenant.js'
import { trustFilter } from '../src/lib/trust.js'
import { Customer } from '../src/modules/customers/customer.model.js'
import { customerFilter, parseLookup } from '../src/modules/customers/customer.queries.js'
import { createCustomerService } from '../src/modules/customers/customer.service.js'
import { HDR, createHarness } from './support/harness.js'
import { tenantOf } from './support/tenants.js'

// Every number, name and GSTIN here is fictional. GSTINs are format-valid only.
const GSTIN_MH = '27ABCDE1234F1Z5'
const GSTIN_GJ = '24ABCDE1234F1Z5'
const sample = { name: 'Ramesh Builders', mobile: '9876543210' }

async function world(harnessOpts) {
  const h = await createHarness(harnessOpts)
  const A = await tenantOf(h, 'a')
  const B = await tenantOf(h, 'b')
  const staff = async (T, email, permissions) => {
    const u = h.make.user({ email })
    h.make.membership(u, T.business, { role: 'STAFF', isPrimaryOwner: false, permissions })
    const a = h.agent(); await h.login(a, email); return a
  }
  A.agents.clerk = await staff(A, 'clerk-a@demo.invalid', { 'customers.manage': true })
  A.agents.biller = await staff(A, 'biller-a@demo.invalid', { 'bills.create': true })
  const make = async (T, over = {}) => (await T.call(T.agents.clerk ?? T.owner, 'post', '/customers', { ...sample, ...over })).body.data
  const actor = (T) => ({ businessId: T.business.id, userId: T.people.owner.user.id, role: 'OWNER', permissions: {} })
  return { h, A, B, make, actor }
}
const get = (T, agent, url) => agent.get(`/api/v1${url}`)

describe('creating customers', () => {
  it('normalizes the mobile, tidies the name, and derives the state from the GSTIN', async () => {
    const { A } = await world()
    const r = await A.call(A.agents.clerk, 'post', '/customers', { name: '  Ramesh   Builders ', mobile: '+91 98765-43210', gstin: ' 27abcde1234f1z5 ', address: '12  Main Road', notes: 'Pays on Fridays' })
    expect(r.status).toBe(201)
    expect(r.body.data).toMatchObject({ name: 'Ramesh Builders', mobile: '9876543210', mobileDisplay: '+91 98765 43210', gstin: GSTIN_MH, stateCode: '27', stateName: 'Maharashtra', address: '12 Main Road', active: true, version: 0 })
  })
  it('keeps optional fields empty rather than inventing them', async () => {
    const { A } = await world()
    const c = (await A.call(A.agents.clerk, 'post', '/customers', sample)).body.data
    expect(c).toMatchObject({ gstin: null, stateCode: null, stateName: null, address: null, billingAddress: null, notes: null })
  })
  it('accepts a state on its own, and a GSTIN with the matching state', async () => {
    const { A } = await world()
    expect((await A.call(A.agents.clerk, 'post', '/customers', { ...sample, stateCode: '24' })).body.data.stateName).toBe('Gujarat')
    expect((await A.call(A.agents.clerk, 'post', '/customers', { name: 'B', mobile: '9876543211', gstin: GSTIN_GJ, stateCode: '24' })).status).toBe(201)
  })
  it('validates every field strictly', async () => {
    const { A } = await world()
    const bad = [
      { ...sample, mobile: '12345' }, { ...sample, mobile: '5876543210' }, { ...sample, mobile: 'call me' }, { ...sample, mobile: 9876543210 }, { name: 'No mobile' }, { mobile: sample.mobile },
      { ...sample, name: '   ' }, { ...sample, name: 'x'.repeat(101) }, { ...sample, gstin: 'NOTAGSTIN' }, { ...sample, gstin: '99ABCDE1234F1Z5' }, { ...sample, gstin: GSTIN_MH, stateCode: '24' },
      { ...sample, stateCode: '99' }, { ...sample, stateCode: 27 }, { ...sample, address: 'x'.repeat(301) }, { ...sample, notes: 'x'.repeat(501) },
      { ...sample, extra: 1 }, { ...sample, active: false }, { ...sample, version: 3 }, { ...sample, id: 'x' },
    ]
    for (const body of bad) expect((await A.call(A.agents.clerk, 'post', '/customers', body)).status, JSON.stringify(body)).toBe(400)
  })
  it('never accepts a business id from the client', async () => {
    const { A, B } = await world()
    for (const extra of [{ businessId: B.business.id }, { BusinessId: B.business.id }, { nested: { businessId: B.business.id } }]) {
      expect((await A.call(A.agents.clerk, 'post', '/customers', { ...sample, ...extra })).status).toBe(400)
    }
  })
})

describe('duplicate policy', () => {
  it('refuses the same mobile in any format and points at the existing customer', async () => {
    const { A, make } = await world()
    const first = await make(A)
    for (const mobile of ['9876543210', '+91 98765 43210', '09876543210', '91-9876543210']) {
      const r = await A.call(A.agents.clerk, 'post', '/customers', { name: 'Someone Else', mobile })
      expect(r.status).toBe(409)
      expect(r.body.error.code).toBe('DUPLICATE_CUSTOMER')
      expect(r.body.error.fields).toMatchObject({ existingCustomerId: first.id, existingCustomerName: 'Ramesh Builders', existingCustomerActive: true })
    }
  })
  it('allows the same name with a different mobile, and the same mobile in another business', async () => {
    const { A, B, make } = await world()
    await make(A)
    expect((await A.call(A.agents.clerk, 'post', '/customers', { name: 'ramesh builders', mobile: '9876543299' })).status).toBe(201)
    expect((await B.call(B.owner, 'post', '/customers', sample)).status).toBe(201)
  })
  it('says so when the existing customer is inactive', async () => {
    const { A, make } = await world()
    const c = await make(A)
    await A.call(A.agents.clerk, 'post', `/customers/${c.id}/deactivate`, {})
    const r = await A.call(A.agents.clerk, 'post', '/customers', { name: 'New', mobile: sample.mobile })
    expect(r.status).toBe(409)
    expect(r.body.error.fields.existingCustomerActive).toBe(false)
    expect(r.body.error.message).toMatch(/inactive/)
  })
  it('two identical requests at once create exactly one customer', async () => {
    const { A, h } = await world()
    const rs = await Promise.all(Array.from({ length: 4 }, () => A.call(A.agents.clerk, 'post', '/customers', sample)))
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    expect(rs.filter((r) => r.status === 409)).toHaveLength(3)
    expect(h.repos.state.customers).toHaveLength(1)
  })
})

describe('editing and status', () => {
  it('updates with an optimistic version and keeps unrelated fields', async () => {
    const { A, make } = await world()
    const c = await make(A, { address: 'Old road', gstin: GSTIN_MH })
    const r = await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, name: 'Ramesh Constructions' })
    expect(r.body.data).toMatchObject({ name: 'Ramesh Constructions', address: 'Old road', gstin: GSTIN_MH, stateCode: '27', version: 1 })
    expect((await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, notes: 'late' })).body.error.code).toBe('STALE_VERSION')
    for (const bad of [{ version: 1 }, { notes: 'x' }, { version: 1, mobile: '1' }, { version: 1, extra: 1 }]) expect((await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, bad)).status).toBe(400)
  })
  it('renames so that search and lookup follow the new name', async () => {
    const { A, make } = await world()
    const c = await make(A)
    await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, name: 'Zed Enterprises' })
    expect((await get(A, A.owner, '/customers/lookup?q=Zed%20Enterprises')).body.data.match).toBe('EXACT')
    expect((await get(A, A.owner, '/customers/lookup?q=Ramesh%20Builders')).body.data.match).toBe('NONE')
    expect((await get(A, A.owner, '/customers?search=zed')).body.data).toHaveLength(1)
  })
  it('protects the mobile number on change', async () => {
    const { A, make } = await world()
    const a = await make(A); const b = await make(A, { name: 'Other', mobile: '9876500000' })
    const r = await A.call(A.agents.clerk, 'patch', `/customers/${b.id}`, { version: 0, mobile: '98765 43210' })
    expect(r.status).toBe(409)
    expect(r.body.error.fields.existingCustomerId).toBe(a.id)
    expect((await A.call(A.agents.clerk, 'patch', `/customers/${a.id}`, { version: 0, mobile: '+91 98765 43210' })).status).toBe(200) // own number, new format: fine
  })
  it('keeps GSTIN and state consistent when either changes', async () => {
    const { A, make } = await world()
    const c = await make(A, { gstin: GSTIN_MH })
    expect((await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, stateCode: '24' })).status).toBe(400)
    const moved = await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, gstin: GSTIN_GJ })
    expect(moved.body.data).toMatchObject({ gstin: GSTIN_GJ, stateCode: '24' })
    const cleared = await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 1, gstin: null })
    expect(cleared.body.data).toMatchObject({ gstin: null, stateCode: '24' })
    expect((await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 2, gstin: GSTIN_MH, stateCode: '24' })).status).toBe(400)
  })
  it('deactivates and reactivates idempotently, and has no delete', async () => {
    const { A, make } = await world()
    const c = await make(A)
    const off = await A.call(A.agents.clerk, 'post', `/customers/${c.id}/deactivate`, {})
    expect(off.body.data).toMatchObject({ active: false, version: 1 })
    expect((await A.call(A.agents.clerk, 'post', `/customers/${c.id}/deactivate`, {})).body.data.version).toBe(1) // no change, no new version
    expect((await A.call(A.agents.clerk, 'post', `/customers/${c.id}/reactivate`, { version: 1 })).body.data.active).toBe(true)
    expect((await A.call(A.agents.clerk, 'post', `/customers/${c.id}/reactivate`, { version: 0 })).body.error.code).toBe('STALE_VERSION')
    expect((await A.call(A.owner, 'delete', `/customers/${c.id}`)).status).toBe(404)
  })
})

describe('who may use customers', () => {
  it('customers.manage writes; bills.create can read and look up; others see nothing', async () => {
    const { A, make } = await world()
    const c = await make(A)
    for (const agent of [A.agents.viewer, A.agents.manage, A.agents.tax]) {
      for (const url of ['/customers', `/customers/${c.id}`, '/customers/lookup?q=ramesh', `/customers/${c.id}/statement`]) expect((await get(A, agent, url)).status, url).toBe(403)
      expect((await A.call(agent, 'post', '/customers', { name: 'X', mobile: '9999900000' })).status).toBe(403)
    }
    for (const url of ['/customers', `/customers/${c.id}`, '/customers/lookup?q=ramesh', `/customers/${c.id}/statement`]) expect((await get(A, A.agents.biller, url)).status, url).toBe(200)
    expect((await A.call(A.agents.biller, 'post', '/customers', { name: 'X', mobile: '9999900000' })).status).toBe(403)
    expect((await A.call(A.agents.biller, 'patch', `/customers/${c.id}`, { version: 0, notes: 'x' })).status).toBe(403)
    expect((await A.call(A.agents.biller, 'post', `/customers/${c.id}/deactivate`, {})).status).toBe(403)
  })
  it('is read-only when the subscription has ended', async () => {
    const h = await createHarness()
    const A = await tenantOf(h, 'a', { sub: { expiresAt: new Date(h.time.t - 60 * 86_400_000), graceUntil: new Date(h.time.t - 50 * 86_400_000) } })
    const r = await A.call(A.owner, 'post', '/customers', sample)
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await get(A, A.owner, '/customers')).status).toBe(200)
  })
})

describe('listing and searching', () => {
  async function seeded() {
    const w = await world()
    const { A, make } = w
    await make(A, { name: 'Anil Traders', mobile: '9000011111', gstin: GSTIN_MH })
    await make(A, { name: 'Bharat Hardware', mobile: '9000022222', stateCode: '24' })
    await make(A, { name: 'Chandra Stores', mobile: '9000033333' })
    const off = await make(A, { name: 'Dead Customer', mobile: '9000044444' })
    await A.call(A.owner, 'post', `/customers/${off.id}/deactivate`, {})
    return w
  }
  const names = (r) => r.body.data.map((c) => c.name)
  it('lists alphabetically with totals and pages', async () => {
    const { A } = await seeded()
    const all = await get(A, A.owner, '/customers')
    expect(names(all)).toEqual(['Anil Traders', 'Bharat Hardware', 'Chandra Stores', 'Dead Customer'])
    expect(all.body.meta.total).toBe(4)
    expect(names(await get(A, A.owner, '/customers?pageSize=2&page=2'))).toEqual(['Chandra Stores', 'Dead Customer'])
    expect(names(await get(A, A.owner, '/customers?sort=recent'))[0]).toBe('Dead Customer')
  })
  it('searches names (any case) and mobile digits, and escapes regex characters', async () => {
    const { A } = await seeded()
    expect(names(await get(A, A.owner, '/customers?search=HARD'))).toEqual(['Bharat Hardware'])
    expect(names(await get(A, A.owner, '/customers?search=9000022'))).toEqual(['Bharat Hardware'])
    expect(names(await get(A, A.owner, '/customers?search=90000-22'))).toEqual(['Bharat Hardware'])
    expect(names(await get(A, A.owner, '/customers?search=%2B91%2090000%2022222'))).toEqual(['Bharat Hardware']) // a full number in any format
    expect((await get(A, A.owner, '/customers?search=.*')).body.data).toEqual([])
    expect((await get(A, A.owner, '/customers?search[$ne]=x')).status).toBe(400)
  })
  it('filters by status, state and GSTIN', async () => {
    const { A } = await seeded()
    expect(names(await get(A, A.owner, '/customers?active=false'))).toEqual(['Dead Customer'])
    expect(names(await get(A, A.owner, '/customers?active=true&hasGstin=true'))).toEqual(['Anil Traders'])
    expect(names(await get(A, A.owner, '/customers?hasGstin=false&active=true'))).toEqual(['Bharat Hardware', 'Chandra Stores'])
    expect(names(await get(A, A.owner, '/customers?stateCode=24'))).toEqual(['Bharat Hardware'])
    for (const bad of ['active=maybe', 'stateCode=99', 'sort=mobile', 'pageSize=500', 'page=0', 'x=1']) expect((await get(A, A.owner, `/customers?${bad}`)).status, bad).toBe(400)
  })
})

describe('lookup with explicit ambiguity', () => {
  const look = async (T, q) => (await get(T, T.owner, `/customers/lookup?q=${encodeURIComponent(q)}`)).body.data
  it('finds one customer by a complete mobile number in any format', async () => {
    const { A, make } = await world()
    const c = await make(A)
    for (const q of ['9876543210', '+91 98765 43210', '098765-43210']) expect(await look(A, q)).toMatchObject({ match: 'EXACT', customer: { id: c.id }, candidates: [] })
    expect(await look(A, '9876543211')).toEqual({ match: 'NONE', customer: null, candidates: [] })
  })
  it('matches a full name exactly, and never picks between two people with the same name', async () => {
    const { A, make } = await world()
    const one = await make(A, { name: 'Suresh Kumar', mobile: '9100000001' })
    expect(await look(A, 'suresh  KUMAR')).toMatchObject({ match: 'EXACT', customer: { id: one.id } })
    const two = await make(A, { name: 'Suresh Kumar', mobile: '9100000002' })
    const r = await look(A, 'Suresh Kumar')
    expect(r.match).toBe('AMBIGUOUS')
    expect(r.customer).toBeNull()
    expect(r.candidates.map((c) => c.id).sort()).toEqual([one.id, two.id].sort())
    expect(await look(A, '9100000002')).toMatchObject({ match: 'EXACT', customer: { id: two.id } }) // the mobile settles it
  })
  it('offers partial matches as suggestions only, never as a match', async () => {
    const { A, make } = await world()
    await make(A, { name: 'Suresh Kumar', mobile: '9100000001' }); await make(A, { name: 'Suresh Patel', mobile: '9100000002' })
    const byName = await look(A, 'sures')
    expect(byName.match).toBe('SUGGESTIONS')
    expect(byName.customer).toBeNull()
    expect(byName.candidates.map((c) => c.name)).toEqual(['Suresh Kumar', 'Suresh Patel'])
    expect((await look(A, '91000')).match).toBe('SUGGESTIONS')
    expect(await look(A, 'zzzz')).toMatchObject({ match: 'NONE' })
    expect((await look(A, '.*')).match).toBe('NONE')
  })
  it('skips inactive customers by name, and reports an inactive mobile owner explicitly', async () => {
    const { A, make } = await world()
    const c = await make(A)
    await A.call(A.owner, 'post', `/customers/${c.id}/deactivate`, {})
    expect(await look(A, 'Ramesh Builders')).toMatchObject({ match: 'NONE' })
    expect(await look(A, '9876543210')).toMatchObject({ match: 'INACTIVE', customer: { id: c.id, active: false } })
  })
  it('rejects text that is too short to be predictable', async () => {
    const { A } = await world()
    for (const q of ['a', '12', ' ']) expect((await get(A, A.owner, `/customers/lookup?q=${encodeURIComponent(q)}`)).status, q).toBe(400)
    expect((await get(A, A.owner, '/customers/lookup')).status).toBe(400)
  })
})

describe('customer history stays inside the business', () => {
  it('shows an empty summary and statement until bills exist', async () => {
    const { A, make } = await world({ extraDeps: { customerHistory: undefined } })
    const c = await make(A)
    expect((await get(A, A.owner, `/customers/${c.id}`)).body.data.summary).toEqual({ billCount: 0, totalBilledPaise: 0, paidPaise: 0, outstandingPaise: 0, source: 'NO_BILL_HISTORY' })
    expect((await get(A, A.owner, `/customers/${c.id}/statement`)).body).toMatchObject({ data: [], meta: { total: 0, source: 'NO_BILL_HISTORY' } })
  })
  it('asks the bills module only about this business, and only for a customer that belongs to it', async () => {
    const calls = []
    const customerHistory = {
      async summary(b, id) { calls.push(['summary', b, id]); return { billCount: 2, totalBilledPaise: 500, paidPaise: 200, outstandingPaise: 300, source: 'BILLS' } },
      async statement(b, id, q) { calls.push(['statement', b, id, q.page]); return { items: [{ kind: 'BILL', number: 'X-1' }], total: 1, totals: { dueDeltaPaise: 300 } } },
    }
    const { A, B, make } = await world({ extraDeps: { customerHistory } })
    const mine = await make(A); const theirs = (await B.call(B.owner, 'post', '/customers', sample)).body.data
    expect((await get(A, A.owner, `/customers/${mine.id}`)).body.data.summary.billCount).toBe(2)
    const st = await get(A, A.owner, `/customers/${mine.id}/statement?page=2`)
    expect(st.body).toMatchObject({ data: [{ number: 'X-1' }], meta: { total: 1, source: 'BILLS', totals: { dueDeltaPaise: 300 } } })
    expect(calls).toEqual([['summary', A.business.id, mine.id], ['statement', A.business.id, mine.id, 2]])
    calls.length = 0
    expect((await get(A, A.owner, `/customers/${theirs.id}`)).status).toBe(404)
    expect((await get(A, A.owner, `/customers/${theirs.id}/statement`)).status).toBe(404)
    expect(calls).toEqual([]) // refused before the bills module was consulted
  })
})

describe('tenant isolation for customers', () => {
  it('Tenant A cannot read, change or deactivate Tenant B customers, and gets the same answer as for a missing id', async () => {
    const { A, B, h } = await world()
    const theirs = (await B.call(B.owner, 'post', '/customers', { name: 'Secret Buyer', mobile: '9555500000' })).body.data
    const missing = 'f'.repeat(24)
    const a = await get(A, A.owner, `/customers/${theirs.id}`); const m = await get(A, A.owner, `/customers/${missing}`)
    expect(a.status).toBe(404)
    expect({ ...a.body.error, requestId: 0 }).toEqual({ ...m.body.error, requestId: 0 })
    expect((await A.call(A.owner, 'patch', `/customers/${theirs.id}`, { version: 0, name: 'HACKED' })).status).toBe(404)
    expect((await A.call(A.owner, 'post', `/customers/${theirs.id}/deactivate`, {})).status).toBe(404)
    expect(h.repos.state.customers.find((c) => c.id === theirs.id)).toMatchObject({ name: 'Secret Buyer', active: true, version: 0 })
    for (const bad of ['abc', '%7B%22%24ne%22%3Anull%7D', 'null']) expect((await get(A, A.owner, `/customers/${bad}`)).status).toBe(404)
  })
  it('lists, searches and lookups never include another business', async () => {
    const { A, B, make } = await world()
    await make(A, { name: 'Alpha Buyer', mobile: '9111100001' })
    await B.call(B.owner, 'post', '/customers', { name: 'Beta Buyer', mobile: '9111100002' })
    expect((await get(A, A.owner, '/customers')).body.data.map((c) => c.name)).toEqual(['Alpha Buyer'])
    expect((await get(A, A.owner, '/customers?search=beta')).body.data).toEqual([])
    expect((await get(A, A.owner, '/customers?search=9111100002')).body.data).toEqual([])
    expect((await get(A, A.owner, '/customers/lookup?q=9111100002')).body.data.match).toBe('NONE')
    expect((await get(A, A.owner, '/customers/lookup?q=Beta%20Buyer')).body.data.match).toBe('NONE')
    expect((await get(A, A.owner, '/customers?search=beta')).body.meta.total).toBe(0)
  })
})

describe('the bill flow (Phase 25 uses these)', () => {
  it('uses an existing active customer of this business, and refuses foreign, missing or inactive ones', async () => {
    const { A, B, h, make, actor } = await world()
    const svc = createCustomerService(h.deps)
    const mine = await make(A); const theirs = (await B.call(B.owner, 'post', '/customers', sample)).body.data
    const ok = await svc.resolveForBill(actor(A), { customerId: mine.id })
    expect(ok).toMatchObject({ created: false, customer: { id: mine.id }, snapshot: { name: 'Ramesh Builders', mobile: '9876543210' } })
    for (const id of [theirs.id, 'e'.repeat(24), 'nope']) await expect(svc.resolveForBill(actor(A), { customerId: id })).rejects.toMatchObject({ status: 400, fields: { customerId: expect.any(String) } })
    await A.call(A.owner, 'post', `/customers/${mine.id}/deactivate`, {})
    await expect(svc.resolveForBill(actor(A), { customerId: mine.id })).rejects.toMatchObject({ status: 400 })
  })
  it('needs exactly one of an existing customer or a new one', async () => {
    const { A, h, actor } = await world()
    const svc = createCustomerService(h.deps)
    await expect(svc.resolveForBill(actor(A), {})).rejects.toMatchObject({ status: 400 })
    await expect(svc.resolveForBill(actor(A), { customerId: 'a'.repeat(24), draft: sample })).rejects.toMatchObject({ status: 400 })
  })
  it('creates a new customer inside the bill transaction, and leaves NOTHING behind when the bill fails', async () => {
    const { A, h, actor } = await world()
    const svc = createCustomerService(h.deps)
    const auditBefore = h.repos.state.audit.length
    await expect(svc.withDraftTransaction(actor(A), { draft: { ...sample, gstin: GSTIN_MH } }, async (resolved) => {
      expect(resolved.created).toBe(true)
      expect(h.repos.state.customers).toHaveLength(1) // visible inside the transaction
      throw new Error('bill failed after the customer step')
    })).rejects.toThrow('bill failed')
    expect(h.repos.state.customers).toHaveLength(0)
    expect(h.repos.state.audit).toHaveLength(auditBefore)
    const done = await svc.withDraftTransaction(actor(A), { draft: sample }, async (resolved) => resolved)
    expect(h.repos.state.customers).toHaveLength(1)
    expect(done.snapshot).toMatchObject({ name: 'Ramesh Builders', mobile: '9876543210', gstin: null })
  })
  it('a new customer on the bill follows the same duplicate and permission rules', async () => {
    const { A, h, make, actor } = await world()
    const svc = createCustomerService(h.deps)
    const existing = await make(A)
    await expect(svc.resolveForBill(actor(A), { draft: { name: 'Again', mobile: '98765 43210' } })).rejects.toMatchObject({ code: 'DUPLICATE_CUSTOMER', fields: { existingCustomerId: existing.id } })
    const biller = { ...actor(A), role: 'STAFF', permissions: { 'bills.create': true } }
    await expect(svc.resolveForBill(biller, { draft: { name: 'New', mobile: '9000000009' } })).rejects.toMatchObject({ status: 403 })
    expect((await svc.resolveForBill({ ...biller, permissions: { 'customers.manage': true } }, { draft: { name: 'New', mobile: '9000000009' } })).created).toBe(true)
  })
})

describe('audit', () => {
  it('records field names only, never names or numbers', async () => {
    const { A, h, make } = await world()
    const c = await make(A, { name: 'Private Person', mobile: '9222200000', gstin: GSTIN_MH })
    await A.call(A.agents.clerk, 'patch', `/customers/${c.id}`, { version: 0, notes: 'Secret note', mobile: '9222200001' })
    await A.call(A.agents.clerk, 'post', `/customers/${c.id}/deactivate`, {})
    const entries = h.repos.state.audit.filter((e) => e.action.startsWith('customer.'))
    expect(entries.map((e) => e.action)).toEqual(['customer.create', 'customer.update', 'customer.deactivate'])
    expect([...entries[1].metadata.fields].sort()).toEqual(['mobile', 'notes'])
    expect(JSON.stringify(entries)).not.toMatch(/Private Person|9222200|Secret note|27ABCDE/)
  })
})

describe('pure helpers and database filters', () => {
  it('normalizes mobile numbers', () => {
    expect(normalizeMobile('+91 98765 43210')).toBe('9876543210')
    expect(normalizeMobile('098765-43210')).toBe('9876543210')
    for (const bad of ['', '12345', '5876543210', '98765432101', 'abcdefghij', '9876543210x', null, undefined]) expect(normalizeMobile(bad), String(bad)).toBeNull()
  })
  it('checks the GSTIN format and state code only', () => {
    expect(gstinError(GSTIN_MH)).toBeNull()
    expect(gstinError('27abcde1234f1z5')).toBeNull()
    expect(gstinError('99ABCDE1234F1Z5')).toMatch(/state code/)
    for (const bad of ['', '27ABCDE1234F1Z', '27ABCDE1234F0Z5', '27ABCDE12345F1Z5']) expect(gstinError(bad), bad).toBeTruthy()
  })
  it('understands lookup text in a predictable way', () => {
    expect(parseLookup('98765 43210')).toEqual({ kind: 'mobile', mobile: '9876543210' })
    expect(parseLookup('987')).toEqual({ kind: 'partialMobile', digits: '987' })
    expect(parseLookup('98')).toEqual({ kind: 'tooShort' })
    expect(parseLookup('Ab')).toEqual({ kind: 'name', key: 'ab' })
    expect(parseLookup('  A  ')).toEqual({ kind: 'tooShort' })
    expect(parseLookup('')).toEqual({ kind: 'empty' })
    expect(parseLookup('Shop 21')).toEqual({ kind: 'name', key: 'shop 21' })
  })
  it('builds filters that run under mingo and survive sanitizeFilter', () => {
    const docs = [{ nameKey: 'anil traders', mobile: '9000011111', gstin: 'X', active: true, stateCode: '27' }, { nameKey: 'bharat', mobile: '9000022222', gstin: null, active: true, stateCode: null }]
    const run = (q) => docs.filter((d) => new Query(customerFilter(q)).test(d)).map((d) => d.nameKey)
    expect(run({ search: 'TRAD' })).toEqual(['anil traders'])
    expect(run({ search: '22222' })).toEqual(['bharat'])
    expect(run({ hasGstin: true })).toEqual(['anil traders'])
    expect(run({ hasGstin: false })).toEqual(['bharat'])
    expect(run({ search: '.*' })).toEqual([])
    mongoose.set('sanitizeFilter', true); mongoose.set('strictQuery', true)
    const id = 'a'.repeat(24)
    const q = Customer.find(trustFilter(tenantFilter(id, customerFilter({ search: 'abc', active: true, stateCode: '27', hasGstin: true }))))
    q._castConditions()
    expect(q.error()).toBeFalsy()
    const q2 = Customer.find(trustFilter(tenantFilter(id, customerFilter({ search: '98765', hasGstin: false }))))
    q2._castConditions()
    expect(q2.error()).toBeFalsy()
  })
})
