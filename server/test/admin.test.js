import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HDR, PASSWORD, createHarness } from './support/harness.js'

const A = '/api/v1/admin'
const AUTH = `${A}/auth`

async function setup() {
  const h = await createHarness()
  h.make.user({ email: 'admin@demo.invalid', platformRole: 'ADMIN', name: 'Platform Admin' })
  const admin = h.agent()
  await h.login(admin, 'admin@demo.invalid', PASSWORD, AUTH)
  const post = (url, body) => admin.post(`${A}${url}`).set(HDR).send(body)
  const patch = (url, body) => admin.patch(`${A}${url}`).set(HDR).send(body)
  const get = (url) => admin.get(`${A}${url}`)
  const newBiz = (name = 'Sarthak Traders', owner = { name: 'Rohit Sharma', email: 'rohit@demo.invalid' }, extra = {}) =>
    post('/businesses', { business: { name, ...extra }, owner })
  return { h, admin, post, patch, get, newBiz }
}
const actions = (h) => h.repos.state.audit.map((e) => e.action)

describe('business provisioning', () => {
  it('creates a business and its primary owner together, and shows the temporary password once', async () => {
    const { h, newBiz, get } = await setup()
    const res = await newBiz('Sarthak Traders', { name: 'Rohit Sharma', email: 'Rohit@Demo.invalid', mobile: '98765 43210' }, { contact: { mobile: '9123456789' }, address: { city: 'Thane', stateCode: '27' } })
    expect(res.status).toBe(201)
    const d = res.body.data
    expect(d.business.status).toBe('PENDING')
    expect(d.business.slug).toBe('sarthak-traders')
    expect(d.business.primaryOwner.email).toBe('rohit@demo.invalid')
    expect(d.owner.mobile).toBe('9876543210')
    expect(d.temporaryPassword).toHaveLength(14)
    expect(d.owner.mustChangePassword).toBe(true)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(JSON.stringify(d)).not.toMatch(/passwordHash/)

    const again = await get(`/businesses/${d.business.id}`)
    expect(again.body.data.primaryOwner.name).toBe('Rohit Sharma')
    expect(JSON.stringify(again.body)).not.toContain(d.temporaryPassword)

    const m = h.repos.state.memberships
    expect(m).toHaveLength(1)
    expect(m[0]).toMatchObject({ role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', businessId: d.business.id })
    expect(h.repos.state.businesses[0].primaryOwnerMembershipId).toBe(m[0].id)
    expect(actions(h)).toEqual(expect.arrayContaining(['business.create', 'owner.create']))
    expect(JSON.stringify(h.repos.state.audit)).not.toContain(d.temporaryPassword)
  })

  it('lets the new owner sign in only after activation, and forces a password change', async () => {
    const { h, newBiz, post } = await setup()
    const { business, temporaryPassword } = (await newBiz()).body.data
    const owner = h.agent()
    expect((await h.login(owner, 'rohit@demo.invalid', temporaryPassword)).body.error.code).toBe('NO_ACTIVE_BUSINESS')
    expect((await post(`/businesses/${business.id}/status`, { status: 'ACTIVE' })).status).toBe(200)
    const ok = await h.login(owner, 'rohit@demo.invalid', temporaryPassword)
    expect(ok.status).toBe(200)
    expect(ok.body.data.user.mustChangePassword).toBe(true)
    const blocked = await owner.get('/api/v1/products')
    expect(blocked.status).toBe(403)
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED')
    const change = await h.post(owner, '/api/v1/auth/change-password', { currentPassword: temporaryPassword, newPassword: 'my-own-new-password' })
    expect(change.status).toBe(200)
    expect((await owner.get('/api/v1/products')).status).toBe(200) // the business routes are reachable now
  })

  it('can create an already-active business and can attach an existing person as owner', async () => {
    const { h, post } = await setup()
    const person = h.make.user({ email: 'multi@demo.invalid' })
    const res = await post('/businesses', { business: { name: 'Second Shop' }, owner: { userId: person.id }, status: 'ACTIVE' })
    expect(res.status).toBe(201)
    expect(res.body.data.business.status).toBe('ACTIVE')
    expect(res.body.data.temporaryPassword).toBeUndefined()
    expect(h.repos.state.users.filter((u) => u.email === 'multi@demo.invalid')).toHaveLength(1)
    const adminUser = h.repos.state.users.find((u) => u.platformRole === 'ADMIN')
    expect((await post('/businesses', { business: { name: 'Third Shop' }, owner: { userId: adminUser.id } })).status).toBe(404)
  })

  it('rejects duplicates and rolls everything back', async () => {
    const { h, newBiz } = await setup()
    await newBiz('Alpha Traders', { name: 'A One', email: 'a1@demo.invalid' })
    const slugDup = await newBiz('Alpha Traders', { name: 'B One', email: 'b1@demo.invalid' })
    expect(slugDup.status).toBe(409)
    expect(slugDup.body.error.fields.slug).toBeDefined()
    const emailDup = await newBiz('Beta Traders', { name: 'C One', email: 'a1@demo.invalid' })
    expect(emailDup.status).toBe(409)
    expect(emailDup.body.error.fields.email).toBeDefined()
    expect(h.repos.state.businesses).toHaveLength(1)
    expect(h.repos.state.memberships).toHaveLength(1)
    expect(h.repos.state.users.filter((u) => u.platformRole === 'NONE')).toHaveLength(1)
  })

  it('validates the input strictly', async () => {
    const { post } = await setup()
    const base = { business: { name: 'X Shop' }, owner: { name: 'Owner', email: 'o@demo.invalid' } }
    expect((await post('/businesses', { ...base, owner: { name: 'No Contact' } })).status).toBe(400)
    expect((await post('/businesses', { ...base, business: { name: 'X Shop', timezone: 'Mars/Base' } })).status).toBe(400)
    expect((await post('/businesses', { ...base, business: { name: 'X Shop', slug: 'Bad Slug!' } })).status).toBe(400)
    expect((await post('/businesses', { ...base, extra: 1 })).status).toBe(400)
    expect((await post('/businesses', { ...base, business: { name: 'X Shop', status: 'ACTIVE' } })).status).toBe(400)
    expect((await post('/businesses', { ...base, status: 'SUSPENDED' })).status).toBe(400)
    expect((await post('/businesses', { business: { name: '!!' }, owner: base.owner })).status).toBe(400)
  })
})

describe('business listing and editing', () => {
  it('searches, filters, sorts and paginates', async () => {
    const { newBiz, get, post } = await setup()
    const names = ['Zeta Hardware', 'Alpha Traders', 'Mango Sales', 'Beta Supplies', 'Alpha Steel']
    const ids = []
    for (const [i, n] of names.entries()) ids.push((await newBiz(n, { name: `Owner ${i}`, email: `o${i}@demo.invalid` })).body.data.business.id)
    await post(`/businesses/${ids[1]}/status`, { status: 'ACTIVE' })

    const all = await get('/businesses?pageSize=2&page=2&sort=name&order=asc')
    expect(all.body.meta).toEqual({ page: 2, pageSize: 2, total: 5 })
    expect(all.body.data.map((b) => b.name)).toEqual(['Beta Supplies', 'Mango Sales'])
    expect((await get('/businesses?search=alpha')).body.meta.total).toBe(2)
    expect((await get('/businesses?search=a.pha')).body.meta.total).toBe(0)
    expect((await get('/businesses?status=ACTIVE')).body.data.map((b) => b.name)).toEqual(['Alpha Traders'])
    expect((await get('/businesses?pageSize=500')).status).toBe(400)
    expect((await get('/businesses?sort=password')).status).toBe(400)
    const first = (await get('/businesses?sort=name&order=asc&pageSize=1')).body.data[0]
    expect(first.name).toBe('Alpha Steel')
    expect(first.primaryOwner.name).toBe('Owner 4')
  })

  it('edits the profile, merges nested fields and protects the slug', async () => {
    const { newBiz, patch, get } = await setup()
    const { business } = (await newBiz('Edit Me', undefined, { contact: { mobile: '9123456789', email: 'shop@demo.invalid' } })).body.data
    const res = await patch(`/businesses/${business.id}`, { legalName: 'Edit Me Pvt Ltd', contact: { mobile: '9000000001' }, address: { city: 'Pune' }, adminNotes: 'Pilot' })
    expect(res.status).toBe(200)
    expect(res.body.data.contact).toEqual({ mobile: '9000000001', email: 'shop@demo.invalid' })
    expect(res.body.data.address.city).toBe('Pune')
    expect((await patch(`/businesses/${business.id}`, { slug: 'new-slug' })).status).toBe(400)
    expect((await patch(`/businesses/${business.id}`, {})).status).toBe(400)
    expect((await get('/businesses/not-an-id')).status).toBe(400)
    expect((await get(`/businesses/${'a'.repeat(24)}`)).status).toBe(404)
  })
})

describe('business status and archive', () => {
  it('enforces the allowed transitions and reasons, and records history', async () => {
    const { h, newBiz, post, patch } = await setup()
    const { business, temporaryPassword } = (await newBiz()).body.data
    const url = `/businesses/${business.id}/status`
    expect((await post(url, { status: 'PENDING' })).status).toBe(409)
    expect((await post(url, { status: 'SUSPENDED' })).status).toBe(409)
    expect((await post(url, { status: 'ACTIVE' })).body.data.status).toBe('ACTIVE')

    const owner = h.agent(); await h.login(owner, 'rohit@demo.invalid', temporaryPassword)
    expect((await owner.get('/api/v1/auth/me')).status).toBe(200)

    expect((await post(url, { status: 'SUSPENDED' })).body.error.fields.reason).toBeDefined()
    const sus = await post(url, { status: 'SUSPENDED', reason: 'Unpaid invoice' })
    expect(sus.body.data.status).toBe('SUSPENDED')
    expect(sus.body.data.statusReason).toBe('Unpaid invoice')
    expect((await owner.get('/api/v1/auth/me')).body.error.code).toBe('ACCOUNT_SUSPENDED')
    expect((await post(url, { status: 'ACTIVE' })).body.data.status).toBe('ACTIVE')
    expect((await owner.get('/api/v1/auth/me')).status).toBe(200)
    expect((await post(url, { status: 'ARCHIVED' })).status).toBe(400)

    const hist = h.repos.state.businesses[0].statusHistory.map((e) => `${e.from}>${e.to}`)
    expect(hist).toEqual([ 'null>PENDING', 'PENDING>ACTIVE', 'ACTIVE>SUSPENDED', 'SUSPENDED>ACTIVE'])
    expect(actions(h).filter((a) => a === 'business.status')).toHaveLength(3)
    void patch
  })

  it('archives only after the name is confirmed, and an archived business is frozen', async () => {
    const { h, newBiz, post, patch } = await setup()
    const { business, temporaryPassword } = (await newBiz('Close Me')).body.data
    await post(`/businesses/${business.id}/status`, { status: 'ACTIVE' })
    const url = `/businesses/${business.id}/archive`
    expect((await post(url, { reason: 'Closed', confirmName: 'Wrong Name' })).status).toBe(400)
    expect((await post(url, { confirmName: 'Close Me' })).status).toBe(400)
    const ok = await post(url, { reason: 'Customer closed the shop', confirmName: 'close me' })
    expect(ok.body.data.status).toBe('ARCHIVED')
    expect((await post(url, { reason: 'again', confirmName: 'Close Me' })).status).toBe(409)
    expect((await patch(`/businesses/${business.id}`, { name: 'Renamed' })).status).toBe(409)
    expect((await post(`/businesses/${business.id}/status`, { status: 'ACTIVE' })).status).toBe(409)
    expect((await h.login(h.agent(), 'rohit@demo.invalid', temporaryPassword)).body.error.code).toBe('NO_ACTIVE_BUSINESS')
    expect(actions(h)).toContain('business.archive')
  })
})

describe('owner management', () => {
  async function withOwners() {
    const s = await setup()
    const a = (await s.newBiz('Alpha Traders', { name: 'Asha Patil', email: 'asha@demo.invalid', mobile: '9811111111' })).body.data
    const b = (await s.newBiz('Beta Supplies', { name: 'Bharat Rao', email: 'bharat@demo.invalid' })).body.data
    return { ...s, a, b }
  }

  it('lists, searches and filters owners with their businesses', async () => {
    const { get, post, a } = await withOwners()
    const list = await get('/owners?sort=name&order=asc')
    expect(list.body.meta.total).toBe(2)
    expect(list.body.data[0].businesses[0]).toMatchObject({ businessName: 'Alpha Traders', isPrimaryOwner: true })
    expect((await get('/owners?search=9811')).body.data.map((o) => o.name)).toEqual(['Asha Patil'])
    expect((await get('/owners?search=bharat')).body.meta.total).toBe(1)
    await post(`/owners/${a.owner.id}/status`, { status: 'DISABLED', reason: 'Left the company' })
    expect((await get('/owners?status=DISABLED')).body.data.map((o) => o.name)).toEqual(['Asha Patil'])
    expect((await get(`/owners/${a.owner.id}`)).body.data.disabledReason).toBe('Left the company')
  })

  it('only shows real owners (not admins, not strangers)', async () => {
    const { h, get } = await withOwners()
    const stranger = h.make.user({ email: 'stranger@demo.invalid' })
    const admin = h.repos.state.users.find((u) => u.platformRole === 'ADMIN')
    expect((await get(`/owners/${stranger.id}`)).status).toBe(404)
    expect((await get(`/owners/${admin.id}`)).status).toBe(404)
  })

  it('updates owner details with conflict and identifier checks', async () => {
    const { patch, a, b } = await withOwners()
    const ok = await patch(`/owners/${a.owner.id}`, { name: 'Asha P.', mobile: '9822222222' })
    expect(ok.body.data).toMatchObject({ name: 'Asha P.', mobile: '9822222222', email: 'asha@demo.invalid' })
    expect((await patch(`/owners/${a.owner.id}`, { email: 'bharat@demo.invalid' })).status).toBe(409)
    expect((await patch(`/owners/${a.owner.id}`, { email: null, mobile: null })).status).toBe(400)
    expect((await patch(`/owners/${b.owner.id}`, { email: null })).status).toBe(400)
    expect((await patch(`/owners/${a.owner.id}`, { email: null })).body.data.email).toBeNull()
    expect((await patch(`/owners/${a.owner.id}`, { platformRole: 'ADMIN' })).status).toBe(400)
  })

  it('disables and enables accounts, cutting off open sessions immediately', async () => {
    const { h, post, a, b } = await withOwners()
    await post(`/businesses/${a.business.id}/status`, { status: 'ACTIVE' })
    const owner = h.agent(); await h.login(owner, 'asha@demo.invalid', a.temporaryPassword)
    expect((await owner.get('/api/v1/auth/me')).status).toBe(200)
    expect((await post(`/owners/${a.owner.id}/status`, { status: 'DISABLED' })).body.error.fields.reason).toBeDefined()
    expect((await post(`/owners/${a.owner.id}/status`, { status: 'DISABLED', reason: 'Security review' })).status).toBe(200)
    expect((await owner.get('/api/v1/auth/me')).status).toBe(401)
    expect((await post(`/owners/${a.owner.id}/status`, { status: 'DISABLED', reason: 'again' })).status).toBe(409)
    expect((await post(`/owners/${a.owner.id}/status`, { status: 'ACTIVE' })).body.data.status).toBe('ACTIVE')
    expect((await h.login(h.agent(), 'asha@demo.invalid', a.temporaryPassword)).status).toBe(200)
    void b
  })

  it('resets a password with a one-time value, unlocks the account and signs out old sessions', async () => {
    const { h, post, a } = await withOwners()
    await post(`/businesses/${a.business.id}/status`, { status: 'ACTIVE' })
    const owner = h.agent(); await h.login(owner, 'asha@demo.invalid', a.temporaryPassword)
    for (let i = 0; i < 5; i++) await h.login(h.agent(), 'asha@demo.invalid', 'wrong-password-x')
    const reset = await post(`/owners/${a.owner.id}/reset-password`, {})
    expect(reset.status).toBe(200)
    const fresh = reset.body.data.temporaryPassword
    expect(fresh).not.toBe(a.temporaryPassword)
    expect((await owner.get('/api/v1/auth/me')).status).toBe(401)
    expect((await h.login(h.agent(), 'asha@demo.invalid', a.temporaryPassword)).status).toBe(401)
    const again = await h.login(h.agent(), 'asha@demo.invalid', fresh)
    expect(again.status).toBe(200)
    expect(again.body.data.user.mustChangePassword).toBe(true)
    expect(JSON.stringify(h.repos.state.audit)).not.toContain(fresh)
    expect(actions(h)).toContain('owner.reset_password')
  })

  it('creates an owner only for a business that has none', async () => {
    const { h, post, a } = await withOwners()
    const blocked = await post(`/businesses/${a.business.id}/owners`, { owner: { name: 'Second', email: 's@demo.invalid' } })
    expect(blocked.status).toBe(409)
    expect(h.repos.state.users.some((u) => u.email === 's@demo.invalid')).toBe(false)

    // Simulate a business whose owner was removed.
    const m = h.repos.state.memberships.find((x) => x.businessId === a.business.id)
    m.status = 'REMOVED'; m.isPrimaryOwner = false
    h.repos.state.businesses.find((x) => x.id === a.business.id).primaryOwnerMembershipId = null
    const ok = await post(`/businesses/${a.business.id}/owners`, { owner: { name: 'Second', email: 's@demo.invalid' } })
    expect(ok.status).toBe(201)
    expect(ok.body.data.temporaryPassword).toBeTruthy()
    expect(h.repos.state.memberships.filter((x) => x.businessId === a.business.id && x.isPrimaryOwner && x.status === 'ACTIVE')).toHaveLength(1)
    expect((await post(`/businesses/${a.business.id}/owners`, { owner: { name: 'Third', email: 't@demo.invalid' } })).status).toBe(409)
  })
})

describe('ownership transfer', () => {
  async function ready() {
    const s = await setup()
    const a = (await s.newBiz('Transfer Co', { name: 'Old Owner', email: 'old@demo.invalid' })).body.data
    await s.post(`/businesses/${a.business.id}/status`, { status: 'ACTIVE' })
    const body = (over = {}) => ({ currentOwnerUserId: a.owner.id, newOwner: { name: 'New Owner', email: 'new@demo.invalid' }, reason: 'Business sold', confirmBusinessName: 'Transfer Co', ...over })
    const url = `/businesses/${a.business.id}/transfer-ownership`
    return { ...s, a, body, url }
  }
  const primaries = (h, id) => h.repos.state.memberships.filter((m) => m.businessId === id && m.isPrimaryOwner && m.status === 'ACTIVE')

  it('moves primary ownership atomically, keeps history and signs the old owner out', async () => {
    const { h, post, a, body, url } = await ready()
    const oldSession = h.agent(); await h.login(oldSession, 'old@demo.invalid', a.temporaryPassword)
    const res = await post(url, body())
    expect(res.status).toBe(200)
    const d = res.body.data
    expect(d.business.primaryOwner.email).toBe('new@demo.invalid')
    expect(d.temporaryPassword).toHaveLength(14)

    expect(primaries(h, a.business.id)).toHaveLength(1)
    const oldM = h.repos.state.memberships.find((m) => m.userId === a.owner.id)
    expect(oldM).toMatchObject({ status: 'REMOVED', isPrimaryOwner: false })
    expect(oldM.history.map((x) => x.action)).toEqual(['ownership.granted', 'ownership.ended:REMOVED'])
    expect(h.repos.state.users.find((u) => u.id === a.owner.id).name).toBe('Old Owner')
    expect(h.repos.state.businesses[0].primaryOwnerMembershipId).toBe(primaries(h, a.business.id)[0].id)

    expect((await oldSession.get('/api/v1/auth/me')).status).toBe(401)
    expect((await h.login(h.agent(), 'old@demo.invalid', a.temporaryPassword)).body.error.code).toBe('NO_ACTIVE_BUSINESS')
    expect((await h.login(h.agent(), 'new@demo.invalid', d.temporaryPassword)).status).toBe(200)
    const audit = h.repos.state.audit.find((e) => e.action === 'owner.transfer')
    expect(audit).toMatchObject({ reason: 'Business sold', businessId: a.business.id })
    expect(audit.metadata).toMatchObject({ fromUserId: a.owner.id, previousOwnerAction: 'REMOVE' })
  })

  it('can keep the previous owner as staff and promote an existing staff member', async () => {
    const { h, post, a, body, url } = await ready()
    const staff = h.make.user({ email: 'staff@demo.invalid' })
    const sm = h.make.membership(staff, h.repos.state.businesses[0], { role: 'STAFF', isPrimaryOwner: false })
    const res = await post(url, body({ newOwner: { userId: staff.id }, previousOwnerAction: 'KEEP_AS_STAFF' }))
    expect(res.status).toBe(200)
    expect(res.body.data.temporaryPassword).toBeUndefined()
    expect(h.repos.state.memberships.find((m) => m.id === sm.id)).toMatchObject({ role: 'OWNER', isPrimaryOwner: true })
    expect(h.repos.state.memberships.find((m) => m.userId === a.owner.id)).toMatchObject({ role: 'STAFF', status: 'ACTIVE', isPrimaryOwner: false })
    expect(primaries(h, a.business.id)).toHaveLength(1)
  })

  it('requires confirmation, a reason, a different person and a real, active, non-admin user', async () => {
    const { h, post, a, body, url } = await ready()
    expect((await post(url, body({ confirmBusinessName: 'Nope' }))).status).toBe(400)
    expect((await post(url, { ...body(), reason: undefined })).status).toBe(400)
    expect((await post(url, body({ newOwner: { userId: a.owner.id } }))).status).toBe(409)
    expect((await post(url, body({ newOwner: { userId: 'f'.repeat(24) } }))).status).toBe(404)
    const admin = h.repos.state.users.find((u) => u.platformRole === 'ADMIN')
    expect((await post(url, body({ newOwner: { userId: admin.id } }))).status).toBe(404)
    const off = h.make.user({ email: 'off@demo.invalid', status: 'DISABLED' })
    expect((await post(url, body({ newOwner: { userId: off.id } }))).status).toBe(409)
    expect((await post(url, body({ newOwner: { name: 'Dup', email: 'old@demo.invalid' } }))).status).toBe(409)
    expect((await post(url, body({ currentOwnerUserId: 'a'.repeat(24) }))).status).toBe(409)
    expect(primaries(h, a.business.id)[0].userId).toBe(a.owner.id)
    expect(h.repos.state.users.filter((u) => u.name === 'Dup')).toHaveLength(0)
  })

  it('lets only one of two simultaneous transfers succeed', async () => {
    const { h, post, a, body, url } = await ready()
    const [r1, r2] = await Promise.all([
      post(url, body({ newOwner: { name: 'Candidate One', email: 'c1@demo.invalid' } })),
      post(url, body({ newOwner: { name: 'Candidate Two', email: 'c2@demo.invalid' } })),
    ])
    expect([r1.status, r2.status].sort()).toEqual([200, 409])
    expect(primaries(h, a.business.id)).toHaveLength(1)
    // The failed transfer left nothing behind.
    expect(h.repos.state.users.filter((u) => /^Candidate/.test(u.name))).toHaveLength(1)
    expect(h.repos.state.audit.filter((e) => e.action === 'owner.transfer')).toHaveLength(1)
  })

  it('refuses a transfer for a business with no owner or an archived business', async () => {
    const { h, post, a, body, url } = await ready()
    expect((await post(`/businesses/${a.business.id}/archive`, { reason: 'closed', confirmName: 'Transfer Co' })).status).toBe(200)
    expect((await post(url, body())).status).toBe(409)
    void h
  })
})

describe('access control and boundaries', () => {
  it('denies unauthenticated callers, business users and other admins\' wrong portal', async () => {
    const { h, newBiz } = await setup()
    const { business, temporaryPassword } = (await newBiz()).body.data
    await h.request().post(`${A}/businesses/${business.id}/status`)
    expect((await h.request().get(`${A}/businesses`)).status).toBe(401)
    expect((await h.request().get(`${A}/owners`)).status).toBe(401)
    expect((await h.request().post(`${A}/businesses`).set(HDR).send({})).status).toBe(401)

    const ownerAgent = h.agent()
    await h.post(h.agent(), `${A}/businesses/${business.id}/status`, { status: 'ACTIVE' }).catch(() => {})
    const biz = h.repos.state.businesses[0]; biz.status = 'ACTIVE'
    await h.login(ownerAgent, 'rohit@demo.invalid', temporaryPassword)
    const res = await ownerAgent.get(`${A}/businesses`)
    expect(res.status).toBe(401)
    expect((await ownerAgent.post(`${A}/businesses/${business.id}/transfer-ownership`).set(HDR).send({})).status).toBe(401)
  })

  it('requires the custom header for admin writes', async () => {
    const { admin } = await setup()
    const res = await admin.post(`${A}/businesses`).send({})
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('CSRF_REJECTED')
  })

  it('admin API never returns tenant business data and its code never imports tenant data modules', async () => {
    const dir = new URL('../src/modules/admin/', import.meta.url)
    const forbidden = /(bills?|payments?|customers?|products?|stock|inventory|invoices?)\//i
    for (const f of readdirSync(dir)) {
      const src = readFileSync(new URL(f, dir), 'utf8')
      const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1])
      expect(imports.filter((i) => forbidden.test(i)), f).toEqual([])
    }
    const { newBiz, get } = await setup()
    const { business } = (await newBiz()).body.data
    const keys = Object.keys((await get(`/businesses/${business.id}`)).body.data)
    expect(keys).not.toEqual(expect.arrayContaining(['bills', 'customers', 'payments']))
  })
})
