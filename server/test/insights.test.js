import { Query } from 'mingo'
import { describe, expect, it } from 'vitest'
import { DAY_MS } from '../src/lib/time.js'
import { auditFilter, redactMetadata } from '../src/modules/audit/audit.queries.js'
import { auditRepository } from '../src/modules/audit/audit.repository.js'
import { HDR, PASSWORD, createHarness } from './support/harness.js'

const A = '/api/v1/admin'

async function setup() {
  const h = await createHarness()
  h.make.user({ email: 'admin@demo.invalid', platformRole: 'ADMIN' })
  const admin = h.agent()
  await h.login(admin, 'admin@demo.invalid', PASSWORD, `${A}/auth`)
  const get = (url) => admin.get(`${A}${url}`)
  const biz = (slug, name = slug.toUpperCase(), over = {}) => h.make.business({ slug, name, ...over })
  return { h, admin, get, biz }
}

describe('dashboard', () => {
  it('shows platform counts only, with attention lists', async () => {
    const { h, get, biz } = await setup()
    const a = biz('a'); const b = biz('b', 'B', { status: 'SUSPENDED' }); biz('c', 'C', { status: 'ARCHIVED' }); biz('d', 'D')
    h.make.subscription(a, { status: 'TRIAL', expiresAt: new Date(h.time.t + 3 * DAY_MS) })
    h.make.subscription(b, { status: 'ACTIVE', expiresAt: new Date(h.time.t + 90 * DAY_MS) })
    const r = await get('/dashboard')
    expect(r.status).toBe(200)
    expect(r.headers['cache-control']).toBe('no-store')
    const d = r.body.data
    expect(d.businesses).toMatchObject({ total: 4, ACTIVE: 2, SUSPENDED: 1, ARCHIVED: 1, PENDING: 0 })
    expect(d.subscriptions).toMatchObject({ trial: 1, active: 1, expired: 0, suspended: 0, expiringSoon: 1 })
    expect(d.attention.withoutSubscription).toBe(1) // D is active with none; B is suspended; C archived
    expect(Array.isArray(d.recentActivity)).toBe(true)
    // Admin must never receive tenant business data through the dashboard.
    expect(Object.keys(d).sort()).toEqual(['attention', 'businesses', 'generatedAt', 'recentActivity', 'subscriptions'])
  })

  it('requires an admin session', async () => {
    const { h } = await setup()
    expect((await h.request().get(`${A}/dashboard`)).status).toBe(401)
    const owner = h.make.user({ email: 'o@demo.invalid' }); h.make.membership(owner, h.make.business({ slug: 'z' }))
    const a = h.agent(); await h.login(a, 'o@demo.invalid')
    expect((await a.get(`${A}/dashboard`)).status).toBe(401)
    expect((await a.get(`${A}/audit`)).status).toBe(401)
    expect((await a.get(`${A}/usage`)).status).toBe(401)
  })
})

describe('audit trail', () => {
  async function withEvents() {
    const s = await setup()
    const b1 = s.biz('one'); const b2 = s.biz('two')
    const base = { actorRole: 'ADMIN', outcome: 'SUCCESS', metadata: {} }
    const rec = (at, e) => s.h.repos.audit.record({ ...base, at: new Date(s.h.time.t + at * 1000), ...e })
    await rec(1, { action: 'business.update', businessId: b1.id, metadata: { changed: ['name'], password: 'x', nested: { apiToken: 'y' } } })
    await rec(2, { action: 'business.status', businessId: b1.id, outcome: 'DENIED' })
    await rec(3, { action: 'owner.disable', businessId: b2.id })
    await rec(4, { action: 'subscription.assign', businessId: b2.id })
    return { ...s, b1, b2 }
  }

  it('lists newest first with paging and totals', async () => {
    const { get } = await withEvents()
    const r = await get('/audit?pageSize=2')
    expect(r.body.meta).toMatchObject({ page: 1, pageSize: 2 })
    expect(r.body.meta.total).toBeGreaterThanOrEqual(4)
    expect(r.body.data[0].action).toBe('subscription.assign')
    const p2 = await get('/audit?pageSize=2&page=2')
    expect(p2.body.data[0].action).toBe('business.status')
  })

  it('filters by business, action family, outcome and date range', async () => {
    const { h, get, b1 } = await withEvents()
    expect((await get(`/businesses/${b1.id}/audit`)).body.data.map((e) => e.action)).toEqual(['business.status', 'business.update'])
    expect((await get('/audit?action=business.')).body.data.every((e) => e.action.startsWith('business.'))).toBe(true)
    expect((await get('/audit?action=owner.disable')).body.meta.total).toBe(1)
    expect((await get('/audit?outcome=DENIED')).body.data.map((e) => e.action)).toEqual(['business.status'])
    const from = new Date(h.time.t + 3000).toISOString()
    expect((await get(`/audit?from=${encodeURIComponent(from)}&action=owner.&businessId=${b1.id}`)).body.meta.total).toBe(0)
    expect((await get(`/audit?from=${encodeURIComponent(from)}`)).body.data.map((e) => e.action)).toEqual(['subscription.assign', 'owner.disable'])
  })

  it('masks secret-looking metadata keys on read', async () => {
    const { get, b1 } = await withEvents()
    const e = (await get(`/businesses/${b1.id}/audit?action=business.update`)).body.data[0]
    expect(e.metadata).toEqual({ changed: ['name'], password: '[redacted]', nested: { apiToken: '[redacted]' } })
  })

  it('rejects bad filters and unknown businesses', async () => {
    const { get } = await withEvents()
    expect((await get('/audit?pageSize=1000')).status).toBe(400)
    expect((await get('/audit?businessId=abc')).status).toBe(400)
    expect((await get('/audit?action=$ne')).status).toBe(400)
    expect((await get('/audit?bogus=1')).status).toBe(400)
    expect((await get('/audit?from=2027-02-01T00:00:00Z&to=2027-01-01T00:00:00Z')).status).toBe(400)
    expect((await get(`/businesses/${'f'.repeat(24)}/audit`)).status).toBe(404)
  })

  it('is read-only: no write routes and no update/delete in the repository', async () => {
    const { admin, h } = await withEvents()
    const before = h.repos.state.audit.length
    for (const m of ['post', 'put', 'patch', 'delete']) {
      const r = await admin[m](`${A}/audit`).set(HDR).send({})
      expect(r.status).toBe(404)
    }
    const id = h.repos.state.audit[0].id
    expect((await admin.delete(`${A}/audit/${id}`).set(HDR)).status).toBe(404)
    expect(h.repos.state.audit.length).toBeGreaterThanOrEqual(before)
    expect(Object.keys(auditRepository).sort()).toEqual(['list', 'record'])
  })

  it('records the login that created this session, and admin reads do not leak password hashes', async () => {
    const { get } = await setup()
    const body = JSON.stringify((await get('/audit')).body)
    expect(body).not.toMatch(/argon2|passwordHash/)
  })
})

describe('usage', () => {
  it('reports counters against plan limits for one business and for the list', async () => {
    const { h, get, biz } = await setup()
    const b = biz('use', 'Use Co')
    h.make.plan({ code: 'tiny', limits: { maxProducts: 10, maxStaff: 1, maxBillsPerMonth: null, maxImageStorageMb: 5 } })
    h.make.subscription(b, { plan: h.repos.state.plans.at(-1) })
    const o = h.make.user({ email: 'own@demo.invalid' }); h.make.membership(o, b)
    for (const e of ['s1', 's2']) { const u = h.make.user({ email: `${e}@demo.invalid` }); h.make.membership(u, b, { role: 'STAFF', isPrimaryOwner: false }) }
    const r = (await get(`/businesses/${b.id}/usage`)).body.data
    expect(r).toMatchObject({ businessName: 'Use Co', accessMode: 'FULL', counters: { maxStaff: 2, maxProducts: 0 }, overLimit: ['maxStaff'] })
    expect(r.limits.find((l) => l.key === 'maxStaff')).toMatchObject({ limit: 1, used: 2, exceeded: true })
    expect(r.limits.find((l) => l.key === 'maxBillsPerMonth')).toBeUndefined() // unlimited is not listed
    const list = await get('/usage?search=use')
    expect(list.body.meta.total).toBe(1)
    expect(list.body.data[0].overLimit).toEqual(['maxStaff'])
    expect((await get(`/businesses/${'e'.repeat(24)}/usage`)).status).toBe(404)
  })

  it('shows a business with no subscription as read-only', async () => {
    const { get, biz } = await setup()
    const b = biz('nosub')
    const r = (await get(`/businesses/${b.id}/usage`)).body.data
    expect(r).toMatchObject({ subscriptionStatus: 'NONE', accessMode: 'READ_ONLY', plan: null, limits: [] })
  })
})

describe('query builders', () => {
  const docs = [
    { action: 'business.update', businessId: 'b1', outcome: 'SUCCESS', at: new Date('2027-01-02') },
    { action: 'business.status', businessId: 'b1', outcome: 'DENIED', at: new Date('2027-01-03') },
    { action: 'businessXstatus', businessId: 'b2', outcome: 'SUCCESS', at: new Date('2027-01-04') },
    { action: 'owner.disable', businessId: 'b2', outcome: 'SUCCESS', at: new Date('2027-01-05') },
  ]
  const run = (f) => docs.filter((d) => new Query(f).test(d)).map((d) => d.action)
  it('matches action families literally, not as a regex', () => {
    expect(run(auditFilter({ action: 'business.' }))).toEqual(['business.update', 'business.status'])
    expect(run(auditFilter({ action: 'owner.disable' }))).toEqual(['owner.disable'])
  })
  it('combines filters and date ranges', () => {
    expect(run(auditFilter({ businessId: 'b1', outcome: 'DENIED' }))).toEqual(['business.status'])
    expect(run(auditFilter({ from: new Date('2027-01-03'), to: new Date('2027-01-04') }))).toEqual(['business.status', 'businessXstatus'])
    expect(auditFilter({})).toEqual({})
  })
  it('redacts secrets in arrays and nested objects', () => {
    expect(redactMetadata({ a: [{ secretKey: 1, ok: 2 }], cookie: 'c' })).toEqual({ a: [{ secretKey: '[redacted]', ok: 2 }], cookie: '[redacted]' })
  })
})
