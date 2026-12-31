import { Query } from 'mingo'
import { describe, expect, it } from 'vitest'
import { Router } from 'express'
import { DAY_MS, calendarDaysLeft } from '../src/lib/time.js'
import { assertWithinLimit, requireFeature } from '../src/modules/subscriptions/entitlements.js'
import { subscriptionFilter } from '../src/modules/subscriptions/subscription.queries.js'
import { HDR, PASSWORD, createHarness } from './support/harness.js'

const A = '/api/v1/admin'
const iso = (ms) => new Date(ms).toISOString()
const planBody = (over = {}) => ({ code: 'starter', name: 'Starter', priceMinor: 49900, interval: 'MONTH', limits: { maxProducts: 50, maxStaff: 1 }, features: { inventory: true, gst: true }, ...over })

async function setup(opts) {
  const h = await createHarness(opts)
  h.make.user({ email: 'admin@demo.invalid', platformRole: 'ADMIN' })
  const admin = h.agent()
  await h.login(admin, 'admin@demo.invalid', PASSWORD, `${A}/auth`)
  const post = (url, body = {}) => admin.post(`${A}${url}`).set(HDR).send(body)
  const patch = (url, body) => admin.patch(`${A}${url}`).set(HDR).send(body)
  const get = (url) => admin.get(`${A}${url}`)
  const business = h.make.business({ name: 'Sub Co' })
  const owner = h.make.user({ email: 'owner@demo.invalid' }); h.make.membership(owner, business)
  const day = (n) => h.time.t + n * DAY_MS
  const travel = async (t) => { h.time.t = t; await h.login(admin, 'admin@demo.invalid', PASSWORD, `${A}/auth`) }
  const ownerAgent = async () => { const a = h.agent(); await h.login(a, 'owner@demo.invalid'); return a }
  const plan = async (over) => (await post('/plans', planBody(over))).body.data
  return { h, admin, post, patch, get, business, owner, day, ownerAgent, plan, travel }
}

describe('plans', () => {
  it('creates, lists and versions plans without rewriting old versions', async () => {
    const { post, patch, get, plan } = await setup()
    const p1 = await plan()
    expect(p1).toMatchObject({ code: 'starter', version: 1, status: 'ACTIVE', limits: { maxProducts: 50, maxStaff: 1 } })
    expect((await post('/plans', planBody())).status).toBe(409)

    const v2 = (await patch(`/plans/${p1.id}`, { priceMinor: 59900, limits: { maxProducts: 80 }, features: { reports: true } })).body.data
    expect(v2).toMatchObject({ version: 2, priceMinor: 59900, limits: { maxProducts: 80, maxStaff: 1 }, features: { inventory: true, gst: true, reports: true } })
    expect(v2.id).not.toBe(p1.id)
    expect((await get(`/plans/${p1.id}`)).body.data.priceMinor).toBe(49900)
    expect((await patch(`/plans/${p1.id}`, { name: 'Old' })).status).toBe(409)

    const latest = (await get('/plans')).body.data
    expect(latest).toHaveLength(1)
    expect(latest[0].version).toBe(2)
    expect((await get('/plans?includeVersions=true')).body.data).toHaveLength(2)
    expect((await get(`/plans/${v2.id}`)).body.data.versions.map((v) => v.version)).toEqual([2, 1])
  })

  it('validates plan terms strictly', async () => {
    const { post } = await setup()
    for (const bad of [{ priceMinor: -1 }, { priceMinor: 9.5 }, { interval: 'WEEK' }, { limits: { maxProducts: -3 } }, { limits: { unknown: 1 } }, { features: { magic: true } }, { code: 'A B' }, { extra: 1 }]) {
      expect((await post('/plans', planBody(bad))).status, JSON.stringify(bad)).toBe(400)
    }
    const unlimited = await post('/plans', planBody({ code: 'pro', limits: { maxProducts: null } }))
    expect(unlimited.body.data.limits.maxProducts).toBeNull()
  })

  it('retires and reactivates plans, has no delete route, and blocks retired plans from assignment', async () => {
    const { h, admin, post, business, plan, day } = await setup()
    const p = await plan()
    expect((await admin.delete(`${A}/plans/${p.id}`).set(HDR)).status).toBe(404)
    expect((await post(`/plans/${p.id}/retire`)).body.data.status).toBe('RETIRED')
    expect((await post(`/plans/${p.id}/retire`)).status).toBe(409)
    const assign = await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    expect(assign.status).toBe(409)
    expect((await post(`/plans/${p.id}/reactivate`)).body.data.status).toBe('ACTIVE')
    expect((await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })).status).toBe(200)
    expect(h.repos.state.audit.map((e) => e.action)).toEqual(expect.arrayContaining(['plan.create', 'plan.retire', 'plan.reactivate']))
  })

  it('is admin only', async () => {
    const { h, ownerAgent } = await setup()
    expect((await h.request().get(`${A}/plans`)).status).toBe(401)
    const o = await ownerAgent()
    expect((await o.get(`${A}/plans`)).status).toBe(401)
  })
})

describe('subscription lifecycle', () => {
  it('assigns a trial, activates, extends, suspends and expires with a full audited history', async () => {
    const { h, post, get, business, plan, day } = await setup()
    const p = await plan()
    const base = `/businesses/${business.id}/subscription`
    expect((await get(base)).body.data.subscription).toBeNull()

    expect((await post(`${base}/assign`, { planId: p.id, mode: 'TRIAL', expiresAt: iso(day(-1)) })).status).toBe(400)
    const t = await post(`${base}/assign`, { planId: p.id, mode: 'TRIAL', expiresAt: iso(day(14)), reason: 'pilot' })
    expect(t.status).toBe(200)
    expect(t.body.data.subscription.status).toBe('TRIAL')
    expect(t.body.data.access).toMatchObject({ status: 'TRIAL', accessMode: 'FULL', remainingDays: 14 })
    expect((await post(`${base}/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })).status).toBe(409)

    expect((await post(`${base}/activate`, { expiresAt: iso(day(365)) })).body.data.subscription.status).toBe('ACTIVE')
    expect((await post(`${base}/activate`, { expiresAt: iso(day(400)) })).status).toBe(409)

    const ext = await post(`${base}/extend`, { days: 30 })
    expect(new Date(ext.body.data.subscription.expiresAt).getTime()).toBe(day(365) + 30 * DAY_MS)
    expect((await post(`${base}/extend`, { expiresAt: iso(day(100)) })).status).toBe(400)
    expect((await post(`${base}/extend`, {})).status).toBe(400)
    expect((await post(`${base}/extend`, { days: 5, expiresAt: iso(day(999)) })).status).toBe(400)

    expect((await post(`${base}/suspend`, {})).status).toBe(400)
    const s = await post(`${base}/suspend`, { reason: 'Payment pending' })
    expect(s.body.data.access).toMatchObject({ status: 'SUSPENDED', accessMode: 'READ_ONLY' })
    expect((await post(`${base}/suspend`, { reason: 'again' })).status).toBe(409)
    expect((await post(`${base}/extend`, { days: 3 })).status).toBe(409)

    const re = await post(`${base}/activate`, { expiresAt: iso(day(500)), reason: 'Paid' })
    expect(re.body.data.access.accessMode).toBe('FULL')
    const ex = await post(`${base}/expire`, { reason: 'Contract ended' })
    expect(ex.body.data.access).toMatchObject({ status: 'EXPIRED', accessMode: 'READ_ONLY' })
    expect((await post(`${base}/expire`, { reason: 'again' })).status).toBe(409)

    const events = (await get(base)).body.data.subscription.history.map((e) => e.event)
    expect(events).toEqual(['trial.start', 'activate', 'extend', 'suspend', 'activate', 'expire'])
    const audits = h.repos.state.audit.filter((e) => e.action.startsWith('subscription.'))
    expect(audits).toHaveLength(6)
    expect(audits.every((e) => e.businessId === business.id && e.actorRole === 'ADMIN')).toBe(true)
  })

  it('records manual payment notes only for the admin', async () => {
    const { post, get, business, plan, day, ownerAgent } = await setup()
    const p = await plan()
    const base = `/businesses/${business.id}/subscription`
    await post(`${base}/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    const n = await post(`${base}/note`, { note: 'Cash received at office', amountPaise: 49900, reference: 'RCPT-12' })
    expect(n.body.data.subscription.manualPaymentNotes[0]).toMatchObject({ note: 'Cash received at office', amountPaise: 49900 })
    expect((await post(`${base}/note`, { note: '' })).status).toBe(400)
    expect((await post(`${base}/note`, { note: 'x', amountPaise: -5 })).status).toBe(400)
    expect((await get(base)).body.data.subscription.manualPaymentNotes).toHaveLength(1)
    const o = await ownerAgent()
    expect(JSON.stringify((await o.get('/api/v1/entitlements')).body)).not.toMatch(/Cash received|RCPT|history|priceMinor/)
  })

  it('refuses an action based on a stale read (optimistic version check)', async () => {
    const { h, post, business, plan, day } = await setup()
    const p = await plan()
    const base = `/businesses/${business.id}/subscription`
    await post(`${base}/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    const stale = structuredClone(h.repos.state.subscriptions[0])
    expect((await post(`${base}/note`, { note: 'someone else edited first' })).status).toBe(200)
    const real = h.deps.subscriptions.findByBusiness
    h.deps.subscriptions.findByBusiness = async () => structuredClone(stale)
    const res = await post(`${base}/suspend`, { reason: 'based on old data' })
    h.deps.subscriptions.findByBusiness = real
    expect(res.status).toBe(409)
    expect(h.repos.state.subscriptions[0].status).toBe('ACTIVE')
    expect(h.repos.state.audit.filter((e) => e.action === 'subscription.suspend')).toHaveLength(0)
  })

  it('does not let a business get a subscription if it is archived or missing', async () => {
    const { h, post, plan, day } = await setup()
    const p = await plan()
    const archived = h.make.business({ slug: 'old', status: 'ARCHIVED' })
    expect((await post(`/businesses/${archived.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })).status).toBe(409)
    expect((await post(`/businesses/${'e'.repeat(24)}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })).status).toBe(404)
    expect((await post(`/businesses/${archived.id}/subscription/suspend`, { reason: 'x' })).status).toBe(404)
  })
})

describe('plan changes and downgrade policy', () => {
  it('applies upgrades now, schedules changes for renewal, and keeps the agreed snapshot when the plan is later edited', async () => {
    const { post, patch, get, business, plan, day } = await setup()
    const basic = await plan()
    const pro = await plan({ code: 'pro', name: 'Pro', priceMinor: 99900, limits: { maxProducts: 500, maxStaff: 5 } })
    const base = `/businesses/${business.id}/subscription`
    await post(`${base}/assign`, { planId: basic.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })

    await patch(`/plans/${basic.id}`, { limits: { maxProducts: 10 } })
    expect((await get(base)).body.data.subscription.planSnapshot.limits.maxProducts).toBe(50)

    expect((await post(`${base}/change`, { planId: basic.id })).status).toBe(409)
    const sched = await post(`${base}/change`, { planId: pro.id })
    expect(sched.body.data.subscription.planSnapshot.code).toBe('starter')
    expect(sched.body.data.subscription.pendingChange.planSnapshot.code).toBe('pro')
    expect(sched.body.data.access.pendingPlan.name).toBe('Pro')

    const now = await post(`${base}/change`, { planId: pro.id, effective: 'NOW' })
    expect(now.body.data.subscription.planSnapshot.code).toBe('pro')
    expect(now.body.data.subscription.pendingChange).toBeNull()
  })

  it('applies a scheduled change only when the subscription is renewed', async () => {
    const { post, business, plan, day, travel } = await setup()
    const basic = await plan(); const pro = await plan({ code: 'pro', name: 'Pro' })
    const base = `/businesses/${business.id}/subscription`
    await post(`${base}/assign`, { planId: basic.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    await post(`${base}/change`, { planId: pro.id })
    const early = await post(`${base}/extend`, { days: 30 })
    expect(early.body.data.subscription.planSnapshot.code).toBe('starter')
    await travel(day(100))
    await post(`${base}/expire`, { reason: 'lapsed' })
    const renewed = await post(`${base}/activate`, { expiresAt: iso(day(130)) })
    expect(renewed.body.data.subscription.planSnapshot.code).toBe('pro')
    expect(renewed.body.data.subscription.pendingChange).toBeNull()
  })

  it('warns about limits that are already exceeded after a downgrade and never deletes data', async () => {
    const { h, post, business, plan, day, ownerAgent } = await setup()
    const big = await plan({ code: 'big', limits: { maxStaff: 5 } })
    const small = await plan({ code: 'small', limits: { maxStaff: 1 } })
    const base = `/businesses/${business.id}/subscription`
    await post(`${base}/assign`, { planId: big.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    for (let i = 0; i < 3; i++) h.make.membership(h.make.user({ email: `s${i}@demo.invalid` }), business, { role: 'STAFF', isPrimaryOwner: false })
    const down = await post(`${base}/change`, { planId: small.id, effective: 'NOW' })
    expect(down.body.data.warnings.join(' ')).toMatch(/maxStaff: using 3, new limit 1/)
    expect(h.repos.state.memberships.filter((m) => m.role === 'STAFF')).toHaveLength(3)
    const o = await (await ownerAgent()).get('/api/v1/entitlements')
    expect(o.body.data.usage.find((u) => u.key === 'maxStaff')).toMatchObject({ limit: 1, used: 3, exceeded: true })
  })
})

describe('entitlement enforcement on the business side', () => {
  const hooks = {
    registerBusinessRoutes: (r) => {
      const t = Router()
      t.get('/things', (_q, s) => s.json({ data: 'list' }))
      t.post('/things', (req, s) => { assertWithinLimit(req.ctx.subscription, 'maxProducts', Number(req.get('x-used') ?? 0)); s.json({ data: 'created' }) })
      t.get('/gated', requireFeature('whatsapp'), (_q, s) => s.json({ data: 'ok' }))
      t.get('/inventory', requireFeature('inventory'), (_q, s) => s.json({ data: 'ok' }))
      r.use(t)
    },
  }

  it('allows full access during the term, grace and warns, then goes read-only (reads still work)', async () => {
    const { h, post, business, plan, day, ownerAgent } = await setup({ hooks })
    const p = await plan()
    await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(10)) })
    const o = await ownerAgent()
    expect((await h.post(o, '/api/v1/things', {})).status).toBe(200)

    h.time.t = day(10) + 2 * DAY_MS
    await h.login(o, 'owner@demo.invalid')
    const grace = await o.get('/api/v1/entitlements')
    expect(grace.body.data).toMatchObject({ status: 'EXPIRED', accessMode: 'GRACE' })
    expect(grace.body.data.warnings[0]).toMatch(/Full access continues/)
    expect((await h.post(o, '/api/v1/things', {})).status).toBe(200)

    h.time.t = day(10) + 8 * DAY_MS
    await h.login(o, 'owner@demo.invalid')
    const ro = await h.post(o, '/api/v1/things', {})
    expect(ro.status).toBe(403)
    expect(ro.body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await o.get('/api/v1/things')).status).toBe(200)
    expect((await o.get('/api/v1/auth/me')).body.data.subscription.accessMode).toBe('READ_ONLY')
    expect((await h.post(o, '/api/v1/auth/change-password', { currentPassword: PASSWORD, newPassword: 'still-can-change-pw' })).status).toBe(200)
  })

  it('keeps subscription expiry and business suspension separate', async () => {
    const { h, post, business, plan, day, ownerAgent } = await setup({ hooks })
    const p = await plan()
    await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    const o = await ownerAgent()
    business.status = 'SUSPENDED'
    expect((await o.get('/api/v1/things')).body.error.code).toBe('ACCOUNT_SUSPENDED')
    business.status = 'ACTIVE'
    expect((await o.get('/api/v1/things')).status).toBe(200)
    await post(`/businesses/${business.id}/subscription/suspend`, { reason: 'unpaid' })
    expect((await o.get('/api/v1/things')).status).toBe(200)
    expect((await h.post(o, '/api/v1/things', {})).body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect(business.status).toBe('ACTIVE')
  })

  it('treats a business without a subscription as read-only', async () => {
    const { h, ownerAgent } = await setup({ hooks })
    const o = await ownerAgent()
    expect((await o.get('/api/v1/things')).status).toBe(200)
    expect((await h.post(o, '/api/v1/things', {})).body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await o.get('/api/v1/entitlements')).body.data.status).toBe('NONE')
  })

  it('enforces plan limits and features on the server', async () => {
    const { h, post, business, plan, day, ownerAgent } = await setup({ hooks })
    const p = await plan({ limits: { maxProducts: 3 }, features: { inventory: true, whatsapp: false } })
    await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(30)) })
    const o = await ownerAgent()
    const create = (used) => o.post('/api/v1/things').set(HDR).set('x-used', String(used)).send({})
    expect((await create(2)).status).toBe(200)
    const full = await create(3)
    expect(full.status).toBe(403)
    expect(full.body.error.code).toBe('PLAN_LIMIT_REACHED')
    expect((await create(7)).status).toBe(403)
    expect((await o.get('/api/v1/gated')).body.error.code).toBe('FEATURE_NOT_IN_PLAN')
    expect((await o.get('/api/v1/inventory')).status).toBe(200)
    void h
  })

  it('shows staff and owners the same safe entitlement summary', async () => {
    const { h, post, business, plan, day } = await setup({ hooks })
    const p = await plan()
    await post(`/businesses/${business.id}/subscription/assign`, { planId: p.id, mode: 'TRIAL', expiresAt: iso(day(3)) })
    const staff = h.make.user({ email: 'staff@demo.invalid' }); h.make.membership(staff, business, { role: 'STAFF', isPrimaryOwner: false })
    const a = h.agent(); await h.login(a, 'staff@demo.invalid')
    const r = await a.get('/api/v1/entitlements')
    expect(r.status).toBe(200)
    expect(r.body.data).toMatchObject({ status: 'TRIAL', accessMode: 'FULL', plan: { name: 'Starter' } })
    expect(r.body.data.warnings[0]).toMatch(/ends on/)
    expect(r.body.data.usage.find((u) => u.key === 'maxStaff').used).toBe(1)
    expect(JSON.stringify(r.body)).not.toMatch(/manualPaymentNotes|history|createdBy/)
  })
})

describe('expiry sweep, alerts and admin views', () => {
  it('marks lapsed subscriptions expired once, audited as the system', async () => {
    const { h, post, get, plan, day, travel } = await setup()
    const p = await plan()
    const b1 = h.make.business({ slug: 'b1', name: 'B One' }); const b2 = h.make.business({ slug: 'b2', name: 'B Two' })
    await post(`/businesses/${b1.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(5)) })
    await post(`/businesses/${b2.id}/subscription/assign`, { planId: p.id, mode: 'TRIAL', expiresAt: iso(day(50)) })
    await travel(day(6))
    expect((await get('/subscriptions?status=EXPIRED')).body.data.map((s) => s.businessName)).toEqual(['B One'])
    expect((await get('/subscriptions?status=ACTIVE')).body.meta.total).toBe(0)
    const sweep = await post('/subscriptions/sweep')
    expect(sweep.body.data.expired).toBe(1)
    expect((await post('/subscriptions/sweep')).body.data.expired).toBe(0)
    expect(h.repos.state.subscriptions.find((s) => s.businessId === b1.id).status).toBe('EXPIRED')
    const auto = h.repos.state.audit.find((e) => e.action === 'subscription.auto_expire')
    expect(auto).toMatchObject({ actorRole: 'SYSTEM', actorUserId: null, businessId: b1.id })
  })

  it('lists expiring-soon, expired and unsubscribed businesses for the admin', async () => {
    const { h, post, get, plan, day, travel } = await setup()
    const p = await plan()
    const mk = (slug) => h.make.business({ slug, name: slug.toUpperCase() })
    const soon = mk('soon'); const later = mk('later'); const gone = mk('gone'); const none = mk('none')
    await post(`/businesses/${soon.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(3)) })
    await post(`/businesses/${later.id}/subscription/assign`, { planId: p.id, mode: 'ACTIVE', expiresAt: iso(day(60)) })
    await post(`/businesses/${gone.id}/subscription/assign`, { planId: p.id, mode: 'TRIAL', expiresAt: iso(day(1)) })
    await travel(day(2))
    const alerts = (await get('/subscriptions/alerts')).body.data
    expect(alerts.expiringSoon.map((s) => s.businessName)).toEqual(['SOON'])
    expect(alerts.expired.map((s) => s.businessName)).toEqual(['GONE'])
    expect(alerts.withoutSubscription.map((s) => s.businessName)).toEqual(expect.arrayContaining(['NONE']))
    expect(alerts.withoutSubscription.map((s) => s.businessName)).not.toContain('SOON')
    const list = await get('/subscriptions?expiringWithinDays=7')
    expect(list.body.data[0]).toMatchObject({ businessName: 'SOON', remainingDays: 1, accessMode: 'FULL' })
    expect((await get('/subscriptions?pageSize=1&page=2')).body.meta).toMatchObject({ page: 2, pageSize: 1 })
    expect((await get('/subscriptions?status=NOPE')).status).toBe(400)
  })
})

describe('time and query helpers', () => {
  it('counts calendar days in the business time zone, not UTC', () => {
    const expiresAt = new Date('2027-01-10T20:00:00Z') // 11 Jan 01:30 in India
    expect(calendarDaysLeft(expiresAt, new Date('2027-01-10T10:00:00Z'), 'Asia/Kolkata')).toBe(1)
    expect(calendarDaysLeft(expiresAt, new Date('2027-01-10T10:00:00Z'), 'UTC')).toBe(0)
    expect(calendarDaysLeft(expiresAt, new Date('2027-01-20T00:00:00Z'), 'Asia/Kolkata')).toBe(0)
  })
  it('effective status filters agree with the stored data (evaluated by a MongoDB query engine)', () => {
    const now = Date.UTC(2027, 0, 10)
    const day = (n) => new Date(now + n * DAY_MS)
    const docs = [
      { id: 1, status: 'ACTIVE', expiresAt: day(5) }, { id: 2, status: 'ACTIVE', expiresAt: day(-1) }, { id: 3, status: 'TRIAL', expiresAt: day(2) },
      { id: 4, status: 'EXPIRED', expiresAt: day(-9) }, { id: 5, status: 'SUSPENDED', expiresAt: day(30) },
    ]
    const ids = (f) => docs.filter((d) => new Query(f).test(d)).map((d) => d.id)
    expect(ids(subscriptionFilter({ status: 'ACTIVE', now }))).toEqual([1])
    expect(ids(subscriptionFilter({ status: 'EXPIRED', now }))).toEqual([2, 4])
    expect(ids(subscriptionFilter({ status: 'SUSPENDED', now }))).toEqual([5])
    expect(ids(subscriptionFilter({ expiringWithinDays: 7, now }))).toEqual([1, 3])
    expect(ids(subscriptionFilter({ status: 'TRIAL', expiringWithinDays: 1, now }))).toEqual([])
  })
})
