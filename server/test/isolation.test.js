// PHASE 21 GATE: automated proof that Tenant A cannot read, change, delete or reference Tenant B's data.
// Drives the real session, auth and tenant middleware with a tenant-owned "widget" resource (test/support/widgets.js).
// Every later feature (products, customers, bills, payments, stock, reports, files) must be added to this matrix.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { HDR, PASSWORD, createHarness } from './support/harness.js'
import { createMemoryTenantRepo, registerWidgetRoutes } from './support/widgets.js'

const API = '/api/v1'
const ADM = `${API}/admin`

async function world() {
  const ref = {}
  const h = await createHarness({ hooks: { registerBusinessRoutes: (r) => registerWidgetRoutes(r, ref) } })
  h.repos.state.widgets = []
  ref.widgets = createMemoryTenantRepo(h.repos.state.widgets)
  ref.deps = h.deps

  const tenant = async (key) => {
    const business = h.make.business({ slug: key, name: `Tenant ${key.toUpperCase()}` })
    h.make.subscription(business)
    const mk = (suffix, role, over = {}) => {
      const user = h.make.user({ email: `${suffix}-${key}@demo.invalid` })
      return { user, membership: h.make.membership(user, business, { role, isPrimaryOwner: role === 'OWNER', ...over }), email: user.email }
    }
    const owner = mk('owner', 'OWNER')
    business.primaryOwnerMembershipId = owner.membership.id
    const staff = mk('staff', 'STAFF', { permissions: { 'products.manage': true } })
    const viewer = mk('viewer', 'STAFF')
    const login = async (who) => { const a = h.agent(); const r = await h.login(a, who.email); expect(r.status).toBe(200); return a }
    return { key, business, owner, staff, viewer, ownerAgent: await login(owner), staffAgent: await login(staff), viewerAgent: await login(viewer) }
  }
  const A = await tenant('a')
  const B = await tenant('b')
  const w = (T, name, qty = 1, extra = {}) => ref.widgets.create(T.business.id, { name, qty, priceMinor: 100, ...extra })
  const a1 = await w(A, 'Alpha bolt', 5); const a2 = await w(A, 'Alpha nut', 7)
  const b1 = await w(B, 'Beta bolt', 11); const b2 = await w(B, 'Beta secret', 13)
  const admin = h.agent()
  h.make.user({ email: 'admin@demo.invalid', platformRole: 'ADMIN' })
  await h.login(admin, 'admin@demo.invalid', PASSWORD, `${ADM}/auth`)
  const mut = (agent, method, url, body) => agent[method](`${API}${url}`).set(HDR).send(body ?? {})
  return { h, ref, A, B, a1, a2, b1, b2, admin, mut }
}

const names = (res) => res.body.data.map((x) => x.name).sort()

describe('direct document id access across tenants', () => {
  it('Tenant A gets 404 for Tenant B ids on read, update and delete, identical to a missing id', async () => {
    const { A, B, b1, ref, mut } = await world()
    const missing = 'f'.repeat(24)
    const read = await A.ownerAgent.get(`${API}/widgets/${b1.id}`)
    const readMissing = await A.ownerAgent.get(`${API}/widgets/${missing}`)
    expect(read.status).toBe(404)
    expect({ ...read.body.error, requestId: 0 }).toEqual({ ...readMissing.body.error, requestId: 0 }) // no existence leak

    const patch = await mut(A.ownerAgent, 'patch', `/widgets/${b1.id}`, { name: 'HACKED' })
    const patchMissing = await mut(A.ownerAgent, 'patch', `/widgets/${missing}`, { name: 'HACKED' })
    expect(patch.status).toBe(404)
    expect(patch.body.error.message).toBe(patchMissing.body.error.message)

    const del = await mut(A.ownerAgent, 'delete', `/widgets/${b1.id}`)
    expect(del.status).toBe(404)
    expect(await ref.widgets.findById(B.business.id, b1.id)).toMatchObject({ name: 'Beta bolt', qty: 11 })
  })

  it('malformed or operator-looking ids never reach the database as operators', async () => {
    const { A } = await world()
    for (const id of ['abc', '%7B%22%24ne%22%3Anull%7D', '..%2F..%2Fadmin', 'null']) {
      expect((await A.ownerAgent.get(`${API}/widgets/${id}`)).status).toBe(404)
    }
    expect((await A.ownerAgent.get(`${API}/widgets?search[$ne]=x`)).status).toBe(400)
  })

  it('a business id used as a document id finds nothing', async () => {
    const { A, B } = await world()
    expect((await A.ownerAgent.get(`${API}/widgets/${B.business.id}`)).status).toBe(404)
  })
})

describe('lists, search, pagination, counts, aggregates and exports', () => {
  it('only ever include the signed-in business', async () => {
    const { A, B } = await world()
    expect(names(await A.ownerAgent.get(`${API}/widgets`))).toEqual(['Alpha bolt', 'Alpha nut'])
    expect(names(await B.ownerAgent.get(`${API}/widgets`))).toEqual(['Beta bolt', 'Beta secret'])
    const r = await A.ownerAgent.get(`${API}/widgets`)
    expect(r.body.meta.total).toBe(2)
  })
  it('search never matches the other tenant', async () => {
    const { A } = await world()
    expect(names(await A.ownerAgent.get(`${API}/widgets?search=bolt`))).toEqual(['Alpha bolt'])
    const none = await A.ownerAgent.get(`${API}/widgets?search=secret`)
    expect(none.body.data).toEqual([])
    expect(none.body.meta.total).toBe(0)
    expect((await A.ownerAgent.get(`${API}/widgets?search=.*`)).body.data).toEqual([]) // regex characters are escaped
  })
  it('pagination and totals are per business', async () => {
    const { A, ref } = await world()
    for (let i = 0; i < 12; i += 1) await ref.widgets.create(A.business.id, { name: `Extra ${i}`, qty: 0, priceMinor: 1 })
    const p1 = await A.ownerAgent.get(`${API}/widgets?pageSize=5&page=1`)
    const p3 = await A.ownerAgent.get(`${API}/widgets?pageSize=5&page=3`)
    const p9 = await A.ownerAgent.get(`${API}/widgets?pageSize=5&page=9`)
    expect(p1.body.meta.total).toBe(14)
    expect(p1.body.data).toHaveLength(5)
    expect(p3.body.data).toHaveLength(4)
    expect(p9.body.data).toEqual([])
  })
  it('aggregates reconcile with the business own rows only', async () => {
    const { A, B } = await world()
    expect((await A.ownerAgent.get(`${API}/widgets/summary`)).body.data).toEqual({ count: 2, totalQty: 12 })
    expect((await B.ownerAgent.get(`${API}/widgets/summary`)).body.data).toEqual({ count: 2, totalQty: 24 })
  })
  it('exports contain only the business own rows', async () => {
    const { A } = await world()
    const csv = (await A.ownerAgent.get(`${API}/widgets/export`)).text
    expect(csv).toContain('Alpha bolt')
    expect(csv).not.toMatch(/Beta/)
  })
})

describe('cross-tenant references', () => {
  it('refuses a parent, in create and update, that belongs to another business', async () => {
    const { A, a1, b1, mut, ref } = await world()
    const bad = await mut(A.ownerAgent, 'post', '/widgets', { name: 'Child', parentId: b1.id })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.parentId).toBeTruthy()
    const upd = await mut(A.ownerAgent, 'patch', `/widgets/${a1.id}`, { parentId: b1.id })
    expect(upd.status).toBe(400)
    expect((await ref.widgets.findById(A.business.id, a1.id)).parentId).toBeUndefined()
    const ok = await mut(A.ownerAgent, 'post', '/widgets', { name: 'Child', parentId: a1.id })
    expect(ok.status).toBe(201)
    expect(ok.body.data.parentId).toBe(a1.id)
  })
  it('refuses a parent id that does not exist anywhere', async () => {
    const { A, mut } = await world()
    expect((await mut(A.ownerAgent, 'post', '/widgets', { name: 'Child', parentId: 'e'.repeat(24) })).status).toBe(400)
  })
})

describe('manipulated business ids', () => {
  it('rejects businessId in body, query, nested objects, arrays and any letter case', async () => {
    const { A, B, mut } = await world()
    const id = B.business.id
    for (const body of [{ name: 'x', businessId: id }, { name: 'x', BusinessID: id }, { name: 'x', meta: { businessId: id } }, { name: 'x', list: [{ businessid: id }] }]) {
      const r = await mut(A.ownerAgent, 'post', '/widgets', body)
      expect(r.status).toBe(400)
      expect(r.body.error.fields.businessId).toBeTruthy()
    }
    expect((await A.ownerAgent.get(`${API}/widgets?businessId=${id}`)).status).toBe(400)
    expect((await A.ownerAgent.get(`${API}/widgets?filter[businessId]=${id}`)).status).toBe(400)
  })
  it('ignores business-looking headers and always uses the session business', async () => {
    const { A } = await world()
    const r = await A.ownerAgent.get(`${API}/widgets`).set({ 'X-Business-Id': 'b'.repeat(24), 'X-Tenant-Id': 'b'.repeat(24) })
    expect(names(r)).toEqual(['Alpha bolt', 'Alpha nut'])
  })
  it('a tampered session cookie does not give access', async () => {
    const { h } = await world()
    const r = await h.agent().get(`${API}/widgets`).set('Cookie', 'billora_sid=s%3Aforged.signature')
    expect(r.status).toBe(401)
  })
})

describe('multi-business users', () => {
  it('see only the business they selected, and cannot select one they do not belong to', async () => {
    const { h, A, B, mut } = await world()
    const u = h.make.user({ email: 'both@demo.invalid' })
    const mA = h.make.membership(u, A.business, { role: 'STAFF', isPrimaryOwner: false })
    const mB = h.make.membership(u, B.business, { role: 'STAFF', isPrimaryOwner: false })
    const a = h.agent()
    expect((await h.login(a, 'both@demo.invalid')).body.data.needsBusinessSelection).toBe(true)
    expect((await a.get(`${API}/widgets`)).body.error.code).toBe('BUSINESS_NOT_SELECTED')
    await mut(a, 'post', '/auth/select-business', { membershipId: mA.id })
    expect(names(await a.get(`${API}/widgets`))).toEqual(['Alpha bolt', 'Alpha nut'])
    await mut(a, 'post', '/auth/select-business', { membershipId: mB.id })
    expect(names(await a.get(`${API}/widgets`))).toEqual(['Beta bolt', 'Beta secret'])
    expect((await mut(A.ownerAgent, 'post', '/auth/select-business', { membershipId: mB.id })).status).toBe(404)
  })
})

describe('owner versus staff permissions', () => {
  it('owner and permitted staff may write; staff without the permission may only read', async () => {
    const { A, mut } = await world()
    expect((await mut(A.ownerAgent, 'post', '/widgets', { name: 'by owner' })).status).toBe(201)
    expect((await mut(A.staffAgent, 'post', '/widgets', { name: 'by staff' })).status).toBe(201)
    expect((await mut(A.viewerAgent, 'post', '/widgets', { name: 'by viewer' })).status).toBe(403)
    const target = (await A.ownerAgent.get(`${API}/widgets`)).body.data[0].id
    expect((await mut(A.viewerAgent, 'patch', `/widgets/${target}`, { name: 'x' })).status).toBe(403)
    expect((await mut(A.viewerAgent, 'delete', `/widgets/${target}`)).status).toBe(403)
    expect((await A.viewerAgent.get(`${API}/widgets`)).status).toBe(200)
  })
  it('a staff member of Tenant A has no power in Tenant B even with the same permission', async () => {
    const { A, B, b1, mut } = await world()
    expect((await mut(A.staffAgent, 'patch', `/widgets/${b1.id}`, { name: 'x' })).status).toBe(404)
    expect(names(await A.staffAgent.get(`${API}/widgets`))).not.toContain(B.business.name)
  })
})

describe('SaaS Admin and tenant data', () => {
  it('an admin session cannot call tenant routes, and tenant sessions cannot call admin routes', async () => {
    const { A, admin } = await world()
    expect((await admin.get(`${API}/widgets`)).status).toBe(401)
    expect((await admin.get(`${API}/widgets/summary`)).status).toBe(401)
    expect((await A.ownerAgent.get(`${ADM}/businesses`)).status).toBe(401)
    expect((await A.ownerAgent.get(`${ADM}/dashboard`)).status).toBe(401)
  })
  it('ordinary admin API responses contain no tenant records', async () => {
    const { A, B, admin } = await world()
    const bodies = []
    for (const url of ['/dashboard', '/businesses', `/businesses/${A.business.id}`, `/businesses/${A.business.id}/usage`, `/businesses/${B.business.id}/audit`, '/usage', '/audit', '/subscriptions', '/owners']) {
      const r = await admin.get(`${ADM}${url}`)
      expect(r.status).toBe(200)
      bodies.push(JSON.stringify(r.body))
    }
    const all = bodies.join('\n')
    expect(all).not.toMatch(/Alpha|Beta|widget/i)
    expect((await admin.get(`${ADM}/widgets`)).status).toBe(404)
  })
})

describe('ownership transfer, suspension and disabled accounts', () => {
  it('after a transfer the old owner is signed out and the new owner only sees that business', async () => {
    const { h, A, B, admin, mut } = await world()
    const res = await mut(admin, 'post', `/admin/businesses/${A.business.id}/transfer-ownership`, {
      currentOwnerUserId: A.owner.user.id, newOwner: { name: 'New Owner', email: 'new-owner@demo.invalid' },
      reason: 'Sold', confirmBusinessName: A.business.name, previousOwnerAction: 'REMOVE',
    })
    expect(res.status).toBe(200)
    expect((await A.ownerAgent.get(`${API}/widgets`)).status).toBe(401) // old session destroyed
    const login = await h.agent().post(`${API}/auth/login`).set(HDR).send({ identifier: A.owner.email, password: PASSWORD })
    expect([401, 403]).toContain(login.status) // removed owner cannot get into A, and has no other business
    h.repos.state.users.find((u) => u.email === 'new-owner@demo.invalid').mustChangePassword = false
    const nu = h.agent()
    expect((await h.login(nu, 'new-owner@demo.invalid', res.body.data.temporaryPassword)).status).toBe(200)
    expect(names(await nu.get(`${API}/widgets`))).toEqual(['Alpha bolt', 'Alpha nut'])
    expect((await nu.get(`${API}/widgets/${B.business.id}`)).status).toBe(404)
  })
  it('a suspended business is blocked and its data is not served', async () => {
    const { A, B, admin, mut } = await world()
    await mut(admin, 'post', `/admin/businesses/${A.business.id}/status`, { status: 'SUSPENDED', reason: 'unpaid' })
    for (const agent of [A.ownerAgent, A.staffAgent, A.viewerAgent]) expect((await agent.get(`${API}/widgets`)).status).toBe(403)
    expect((await B.ownerAgent.get(`${API}/widgets`)).status).toBe(200) // others are unaffected
  })
  it('a disabled user is signed out everywhere and cannot log back in', async () => {
    const { h, A, admin, mut } = await world()
    await mut(admin, 'post', `/admin/owners/${A.owner.user.id}/status`, { status: 'DISABLED', reason: 'abuse' })
    expect((await A.ownerAgent.get(`${API}/widgets`)).status).toBe(401)
    const again = await h.agent().post(`${API}/auth/login`).set(HDR).send({ identifier: A.owner.email, password: PASSWORD })
    expect(again.status).toBe(403)
    expect(again.body.error.code).toBe('ACCOUNT_DISABLED')
    expect((await A.staffAgent.get(`${API}/widgets`)).status).toBe(200) // other users of the business keep working
  })
  it('a removed staff membership loses access immediately', async () => {
    const { h, A } = await world()
    A.staff.membership.status = 'REMOVED'
    expect((await A.staffAgent.get(`${API}/widgets`)).status).toBe(403)
    void h
  })
  it('an expired subscription is read-only but still isolated', async () => {
    const { h, A, B, mut } = await world()
    h.repos.state.subscriptions.find((s) => s.businessId === A.business.id).expiresAt = new Date(h.time.t - 30 * 86_400_000)
    h.repos.state.subscriptions.find((s) => s.businessId === A.business.id).graceUntil = new Date(h.time.t - 20 * 86_400_000)
    expect((await mut(A.ownerAgent, 'post', '/widgets', { name: 'late' })).status).toBe(403)
    expect(names(await A.ownerAgent.get(`${API}/widgets`))).toEqual(['Alpha bolt', 'Alpha nut'])
    expect((await mut(B.ownerAgent, 'post', '/widgets', { name: 'fine' })).status).toBe(201)
  })
})

describe('tenant-specific invoice numbering', () => {
  it('each business has its own gap-free sequence', async () => {
    const { A, B, mut } = await world()
    const n = async (T) => (await mut(T.ownerAgent, 'post', '/invoice-numbers')).body.data.number
    expect([await n(A), await n(A), await n(B), await n(A), await n(B)]).toEqual([1, 2, 1, 3, 2])
  })
  it('concurrent requests never get the same number', async () => {
    const { A, mut } = await world()
    const all = await Promise.all(Array.from({ length: 25 }, () => mut(A.ownerAgent, 'post', '/invoice-numbers')))
    const numbers = all.map((r) => r.body.data.number).sort((x, y) => x - y)
    expect(numbers).toEqual(Array.from({ length: 25 }, (_, i) => i + 1))
  })
})

describe('every tenant-owned model is protected by the tenant plugin', () => {
  // Platform collections are reached only through Admin routes or with ids from the session. Anything else with a
  // businessId field is tenant-owned and MUST use tenantPlugin. Adding a new model without it fails this test.
  // imageIntent and imageCleanup are system job queues: the expiry sweep must read them across businesses, and request-time lookups pin businessId in images.repository.js.
  const PLATFORM = new Set(['audit.model.js', 'membership.model.js', 'subscription.model.js', 'imageIntent.model.js', 'imageCleanup.model.js'])
  const files = []
  const walk = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.model.js')) files.push([f, p]) } }
  walk(fileURLToPath(new URL('../src/modules', import.meta.url)))
  it('has at least the known models', () => expect(files.length).toBeGreaterThanOrEqual(7))
  for (const [name, path] of files) {
    const src = readFileSync(path, 'utf8')
    if (!/businessId/.test(src) || PLATFORM.has(name)) continue
    it(`${name} uses tenantPlugin and no hand-written businessId field`, () => {
      expect(src).toMatch(/schema\.plugin\(tenantPlugin\)/)
      expect(src).not.toMatch(/businessId:\s*\{\s*type/)
    })
  }
})
