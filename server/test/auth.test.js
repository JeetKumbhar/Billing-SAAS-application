import { describe, expect, it } from 'vitest'
import { Router } from 'express'
import { requirePermission, requireRole } from '../src/middleware/auth.js'
import { HDR, PASSWORD, createHarness } from './support/harness.js'

const B = '/api/v1/auth'
const A = '/api/v1/admin/auth'
const cookieOf = (res) => (res.headers['set-cookie'] ?? []).join(';')

async function owner(h, over = {}) {
  const business = h.make.business()
  const user = h.make.user({ email: 'owner@demo.invalid', ...over })
  const membership = h.make.membership(user, business)
  return { business, user, membership }
}

describe('login and session lifecycle', () => {
  it('signs in an owner, sets an HttpOnly cookie and never returns secrets', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    const res = await h.login(a, 'owner@demo.invalid')
    expect(res.status).toBe(200)
    expect(res.body.data.activeBusiness.businessName).toBe('Demo Traders')
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/)
    const cookie = cookieOf(res)
    expect(cookie).toContain('billora_sid=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    const me = await a.get(`${B}/me`)
    expect(me.status).toBe(200)
    expect(me.body.data.role).toBe('OWNER')
    expect(me.body.data.activeBusiness.name).toBe('Demo Traders')
  })

  it('accepts a mobile number login in several formats', async () => {
    const h = await createHarness(); await owner(h, { email: undefined, mobile: '9876543210' })
    for (const id of ['9876543210', '+91 98765 43210', '09876543210']) {
      expect((await h.login(h.agent(), id)).status).toBe(200)
    }
  })

  it('gives the same answer for a wrong password and an unknown account', async () => {
    const h = await createHarness(); await owner(h)
    const wrong = await h.login(h.agent(), 'owner@demo.invalid', 'not-the-password')
    const unknown = await h.login(h.agent(), 'nobody@demo.invalid', 'not-the-password')
    const badFormat = await h.login(h.agent(), 'nonsense', 'x')
    for (const r of [wrong, unknown, badFormat]) {
      expect(r.status).toBe(401)
      expect(r.body.error.code).toBe('INVALID_CREDENTIALS')
    }
    expect(wrong.body.error.message).toBe(unknown.body.error.message)
  })

  it('locks the account after 5 failures and unlocks after the lock period', async () => {
    const h = await createHarness(); const { user } = await owner(h)
    for (let i = 0; i < 5; i++) await h.login(h.agent(), 'owner@demo.invalid', 'wrong-password')
    const locked = await h.login(h.agent(), 'owner@demo.invalid')
    expect(locked.status).toBe(429)
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED')
    h.time.t += 16 * 60_000
    expect((await h.login(h.agent(), 'owner@demo.invalid')).status).toBe(200)
    expect(h.repos.state.audit.some((e) => e.action === 'auth.lockout' && e.actorUserId === user.id)).toBe(true)
  })

  it('refuses a disabled user at login and cuts off an existing session on the next request', async () => {
    const h = await createHarness(); const { user } = await owner(h)
    const a = h.agent()
    expect((await h.login(a, 'owner@demo.invalid')).status).toBe(200)
    user.status = 'DISABLED'
    expect((await a.get(`${B}/me`)).status).toBe(401)
    const res = await h.login(h.agent(), 'owner@demo.invalid')
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED')
  })

  it('blocks a suspended business, including sessions that were already open', async () => {
    const h = await createHarness(); const { business } = await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    business.status = 'SUSPENDED'
    const me = await a.get(`${B}/me`)
    expect(me.status).toBe(403)
    expect(me.body.error.code).toBe('ACCOUNT_SUSPENDED')
    const fresh = await h.login(h.agent(), 'owner@demo.invalid')
    expect(fresh.body.error.code).toBe('NO_ACTIVE_BUSINESS')
  })

  it('stops a session when the membership is removed', async () => {
    const h = await createHarness(); const { membership } = await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    membership.status = 'REMOVED'
    expect((await a.get(`${B}/me`)).status).toBe(403)
  })

  it('logs out and destroys the session', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    const out = await h.post(a, `${B}/logout`, {})
    expect(out.status).toBe(200)
    expect((await a.get(`${B}/me`)).status).toBe(401)
  })

  it('expires a session after the absolute limit', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    h.time.t += 8 * 24 * 3600e3
    expect((await a.get(`${B}/me`)).status).toBe(401)
  })

  it('rotates the session id on login (no session fixation)', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    const first = cookieOf(await h.login(a, 'owner@demo.invalid'))
    const second = cookieOf(await h.login(a, 'owner@demo.invalid'))
    expect(first).not.toEqual(second)
  })

  it('rejects unauthenticated access to protected routes', async () => {
    const h = await createHarness()
    expect((await h.request().get(`${B}/me`)).status).toBe(401)
    expect((await h.request().get('/api/v1/products')).status).toBe(401)
    expect((await h.request().get('/api/v1/admin/businesses')).status).toBe(401)
  })
})

describe('request protections', () => {
  it('rejects state-changing requests without the custom header', async () => {
    const h = await createHarness(); await owner(h)
    const res = await h.request().post(`${B}/login`).send({ identifier: 'owner@demo.invalid', password: PASSWORD })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('CSRF_REJECTED')
  })

  it('validates the body strictly and rejects unknown fields', async () => {
    const h = await createHarness()
    const res = await h.post(h.agent(), `${B}/login`, { identifier: 'a@b.co', password: 'x', isAdmin: true })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
    expect(res.body.error.fields.isAdmin).toBeDefined()
    const empty = await h.post(h.agent(), `${B}/login`, {})
    expect(empty.status).toBe(400)
  })

  it('returns a JSON error for malformed JSON and unknown routes', async () => {
    const h = await createHarness()
    const bad = await h.request().post(`${B}/login`).set(HDR).set('Content-Type', 'application/json').send('{oops')
    expect(bad.status).toBe(400)
    expect(bad.body.error.code).toBe('VALIDATION_FAILED')
    const nf = await h.request().get('/nope')
    expect(nf.status).toBe(404)
    expect(nf.body.error.code).toBe('NOT_FOUND')
  })

  it('refuses a client-supplied businessId on tenant routes', async () => {
    const hooks = { registerBusinessRoutes: (r) => r.post('/echo', (req, res) => res.json({ data: { businessId: req.ctx.businessId } })) }
    const h = await createHarness({ hooks }); const { business } = await owner(h)
    h.make.subscription(business)
    const a = h.agent(); await h.login(a, 'owner@demo.invalid')
    const ok = await h.post(a, '/api/v1/echo', {})
    expect(ok.body.data.businessId).toBe(business.id)
    const inBody = await h.post(a, '/api/v1/echo', { businessId: 'someone-else' })
    expect(inBody.status).toBe(400)
    const inQuery = await a.post('/api/v1/echo?businessId=x').set(HDR).send({})
    expect(inQuery.status).toBe(400)
  })

  it('serves health endpoints and security headers', async () => {
    const h = await createHarness()
    const res = await h.request().get('/health')
    expect(res.body.status).toBe('ok')
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-request-id']).toBeTruthy()
    expect((await h.request().get('/health/ready')).status).toBe(200)
    h.deps.ping = async () => { throw new Error('down') }
  })

  it('reports not-ready when the database is down', async () => {
    const h = await createHarness()
    h.deps.ping = async () => { throw new Error('down') }
    const { createApp } = await import('../src/app.js')
    const app = createApp({ ...h.deps, ping: async () => { throw new Error('down') } })
    const request = (await import('supertest')).default
    expect((await request(app).get('/health/ready')).status).toBe(503)
  })

  it('only allows the configured web origin', async () => {
    const h = await createHarness()
    const ok = await h.request().get('/health').set('Origin', 'http://localhost:5173')
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect(ok.headers['access-control-allow-credentials']).toBe('true')
    const bad = await h.request().get('/health').set('Origin', 'http://evil.example')
    expect(bad.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('business selection', () => {
  it('asks a multi-business user to choose, and refuses someone else\'s membership', async () => {
    const h = await createHarness()
    const b1 = h.make.business({ name: 'Alpha' }); const b2 = h.make.business({ name: 'Beta', slug: 'beta' })
    const u = h.make.user({ email: 'multi@demo.invalid' })
    const m1 = h.make.membership(u, b1); const m2 = h.make.membership(u, b2, { role: 'STAFF', isPrimaryOwner: false })
    const stranger = h.make.user({ email: 's@demo.invalid' }); const other = h.make.business({ slug: 'o' })
    const foreign = h.make.membership(stranger, other)

    const a = h.agent()
    const res = await h.login(a, 'multi@demo.invalid')
    expect(res.body.data.needsBusinessSelection).toBe(true)
    expect(res.body.data.businesses).toHaveLength(2)
    const me = await a.get(`${B}/me`)
    expect(me.body.data.needsBusinessSelection).toBe(true)
    expect((await a.get('/api/v1/products')).body.error.code).toBe('BUSINESS_NOT_SELECTED')

    expect((await h.post(a, `${B}/select-business`, { membershipId: foreign.id })).status).toBe(404)
    const pick = await h.post(a, `${B}/select-business`, { membershipId: m2.id })
    expect(pick.status).toBe(200)
    const after = await a.get(`${B}/me`)
    expect(after.body.data.role).toBe('STAFF')
    expect(after.body.data.activeBusiness.name).toBe('Beta')
    void m1
  })
})

describe('roles and permissions', () => {
  it('enforces role and staff permission flags on routes', async () => {
    const hooks = {
      registerBusinessRoutes: (r) => {
        const t = Router()
        t.get('/owner-only', requireRole('OWNER'), (_q, s) => s.json({ data: 'ok' }))
        t.get('/needs-products', requirePermission('products.manage'), (_q, s) => s.json({ data: 'ok' }))
        t.get('/needs-bills', requirePermission('bills.create'), (_q, s) => s.json({ data: 'ok' }))
        r.use(t)
      },
    }
    const h = await createHarness({ hooks }); const { business } = await owner(h)
    const staff = h.make.user({ email: 'staff@demo.invalid' })
    h.make.membership(staff, business, { role: 'STAFF', isPrimaryOwner: false, permissions: { 'bills.create': true, 'products.manage': false } })

    const o = h.agent(); await h.login(o, 'owner@demo.invalid')
    for (const p of ['owner-only', 'needs-products', 'needs-bills']) expect((await o.get(`/api/v1/${p}`)).status).toBe(200)

    const s = h.agent(); await h.login(s, 'staff@demo.invalid')
    expect((await s.get('/api/v1/owner-only')).status).toBe(403)
    expect((await s.get('/api/v1/needs-products')).status).toBe(403)
    expect((await s.get('/api/v1/needs-bills')).status).toBe(200)
  })
})

describe('platform admin group', () => {
  async function admin(h) { return h.make.user({ email: 'admin@demo.invalid', platformRole: 'ADMIN' }) }

  it('signs in an admin with a separate cookie and rejects a business user there', async () => {
    const h = await createHarness(); await admin(h); await owner(h)
    const a = h.agent()
    const res = await h.login(a, 'admin@demo.invalid', PASSWORD, A)
    expect(res.status).toBe(200)
    expect(cookieOf(res)).toContain('billora_admin=')
    expect(cookieOf(res)).not.toContain('billora_sid=')
    expect((await a.get(`${A}/me`)).body.data.role).toBe('ADMIN')
    const biz = await h.login(h.agent(), 'owner@demo.invalid', PASSWORD, A)
    expect(biz.status).toBe(401)
  })

  it('does not let an admin sign in through the business portal', async () => {
    const h = await createHarness(); await admin(h)
    const res = await h.login(h.agent(), 'admin@demo.invalid')
    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS')
  })

  it('an admin session cannot reach business routes and a business session cannot reach admin routes', async () => {
    const hooks = { registerAdminRoutes: (r) => r.get('/ping', (_q, s) => s.json({ data: 'admin-ok' })) }
    const h = await createHarness({ hooks }); await admin(h); await owner(h)
    const ad = h.agent(); await h.login(ad, 'admin@demo.invalid', PASSWORD, A)
    expect((await ad.get('/api/v1/admin/ping')).body.data).toBe('admin-ok')
    expect((await ad.get('/api/v1/products')).status).toBe(401)
    const ow = h.agent(); await h.login(ow, 'owner@demo.invalid')
    expect((await ow.get('/api/v1/admin/ping')).status).toBe(401)
  })

  it('uses a shorter idle/absolute limit for admin sessions', async () => {
    const h = await createHarness(); await admin(h)
    const a = h.agent(); await h.login(a, 'admin@demo.invalid', PASSWORD, A)
    h.time.t += 9 * 3600e3
    expect((await a.get(`${A}/me`)).status).toBe(401)
  })
})

describe('change password', () => {
  it('requires the current password, enforces policy, and signs out other sessions', async () => {
    const h = await createHarness(); await owner(h)
    const a1 = h.agent(); const a2 = h.agent()
    await h.login(a1, 'owner@demo.invalid'); await h.login(a2, 'owner@demo.invalid')

    const wrong = await h.post(a1, `${B}/change-password`, { currentPassword: 'nope-nope-nope', newPassword: 'a-brand-new-password' })
    expect(wrong.status).toBe(400)
    expect(wrong.body.error.fields.currentPassword).toBeDefined()
    const short = await h.post(a1, `${B}/change-password`, { currentPassword: PASSWORD, newPassword: 'short' })
    expect(short.body.error.fields.newPassword).toMatch(/at least 10/)
    const same = await h.post(a1, `${B}/change-password`, { currentPassword: PASSWORD, newPassword: PASSWORD })
    expect(same.status).toBe(400)
    const asEmail = await h.post(a1, `${B}/change-password`, { currentPassword: PASSWORD, newPassword: 'owner@demo.invalid' })
    expect(asEmail.body.error.fields.newPassword).toBeDefined()

    const ok = await h.post(a1, `${B}/change-password`, { currentPassword: PASSWORD, newPassword: 'a-brand-new-password' })
    expect(ok.status).toBe(200)
    expect((await a1.get(`${B}/me`)).status).toBe(200)
    expect((await a2.get(`${B}/me`)).status).toBe(401)
    expect((await h.login(h.agent(), 'owner@demo.invalid')).status).toBe(401)
    expect((await h.login(h.agent(), 'owner@demo.invalid', 'a-brand-new-password')).status).toBe(200)
  })
})

describe('audit and logging', () => {
  it('audits sign-ins and failures with masked identifiers and truncated IPs', async () => {
    const h = await createHarness(); await owner(h)
    await h.login(h.agent(), 'owner@demo.invalid', 'wrong-password')
    await h.login(h.agent(), 'owner@demo.invalid')
    const actions = h.repos.state.audit.map((e) => `${e.action}:${e.outcome}`)
    expect(actions).toContain('auth.login:FAILED')
    expect(actions).toContain('auth.login:SUCCESS')
    const text = JSON.stringify(h.repos.state.audit)
    expect(text).not.toContain('owner@demo.invalid')
    expect(text).toContain('o***@demo.invalid')
    expect(text).not.toContain(PASSWORD)
  })

  it('never writes passwords, cookies or hashes to the logs', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    await h.post(a, `${B}/change-password`, { currentPassword: PASSWORD, newPassword: 'another-secret-value' })
    await h.login(h.agent(), 'owner@demo.invalid', 'wrong-guess-value')
    const logs = h.logLines.join('')
    expect(logs.length).toBeGreaterThan(0)
    for (const secret of [PASSWORD, 'another-secret-value', 'wrong-guess-value', 'argon2id', 'billora_sid=']) expect(logs).not.toContain(secret)
  })
})

describe('stale session cookies', () => {
  it('lets a user sign in again when their old cookie is no longer valid', async () => {
    const h = await createHarness(); await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    h.time.t += 8 * 24 * 3600e3 // old session passed its absolute limit
    const again = await h.login(a, 'owner@demo.invalid')
    expect(again.status).toBe(200)
    expect((await a.get(`${B}/me`)).status).toBe(200)
  })
  it('lets a user sign in again after their account was disabled and re-enabled', async () => {
    const h = await createHarness(); const { user } = await owner(h)
    const a = h.agent()
    await h.login(a, 'owner@demo.invalid')
    user.sessionVersion += 1
    expect((await h.login(a, 'owner@demo.invalid')).status).toBe(200)
  })
})
