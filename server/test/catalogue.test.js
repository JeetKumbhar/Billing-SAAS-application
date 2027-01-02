import { describe, expect, it } from 'vitest'
import { productFilter, rankFrequentlySold, cleanName, nameKey } from '../src/modules/catalogue/catalogue.queries.js'
import { Query } from 'mingo'
import { createHarness } from './support/harness.js'
import { tenantOf } from './support/tenants.js'

const sample = { name: 'Ultratech Cement 50kg', unit: 'Bag', sellingRatePaise: 42000 }

async function world(opts, harnessOpts) {
  const h = await createHarness(harnessOpts)
  const A = await tenantOf(h, 'a', opts)
  const B = await tenantOf(h, 'b')
  const cat = async (T, name = 'Cement') => (await T.call(T.owner, 'post', '/categories', { name })).body.data
  const prod = async (T, categoryId, over = {}) => (await T.call(T.owner, 'post', '/products', { ...sample, categoryId, ...over })).body.data
  return { h, A, B, cat, prod }
}

describe('categories', () => {
  it('trims and collapses names and blocks case-insensitive duplicates inside one business', async () => {
    const { A, B } = await world()
    const ok = await A.call(A.owner, 'post', '/categories', { name: '  Cement   Bags ' })
    expect(ok.status).toBe(201)
    expect(ok.body.data).toMatchObject({ name: 'Cement Bags', active: true, productCount: 0 })
    const dup = await A.call(A.owner, 'post', '/categories', { name: 'cement bags' })
    expect(dup.status).toBe(409)
    expect(dup.body.error.fields.name).toBeTruthy()
    expect((await B.call(B.owner, 'post', '/categories', { name: 'Cement Bags' })).status).toBe(201) // same name in another business is fine
  })
  it('validates names strictly', async () => {
    const { A } = await world()
    for (const body of [{ name: '   ' }, { name: 'x'.repeat(61) }, {}, { name: 'ok', extra: 1 }, { name: 5 }]) {
      expect((await A.call(A.owner, 'post', '/categories', body)).status).toBe(400)
    }
  })
  it('renames, with duplicate protection, and allows a case-only change to itself', async () => {
    const { A, cat } = await world()
    const c1 = await cat(A, 'Steel'); await cat(A, 'Sand')
    expect((await A.call(A.owner, 'patch', `/categories/${c1.id}`, { name: 'STEEL' })).status).toBe(200)
    expect((await A.call(A.owner, 'patch', `/categories/${c1.id}`, { name: 'sand' })).status).toBe(409)
    expect((await A.call(A.owner, 'patch', `/categories/${'e'.repeat(24)}`, { name: 'Zed' })).status).toBe(404)
  })
  it('lists with product counts and deactivates or reactivates without touching products', async () => {
    const { A, cat, prod } = await world()
    const c = await cat(A); await prod(A, c.id)
    await A.call(A.owner, 'post', `/categories/${c.id}/deactivate`)
    const list = (await A.owner.get('/api/v1/categories')).body.data
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ active: false, productCount: 1 })
    expect((await A.owner.get('/api/v1/categories?active=true')).body.data).toEqual([])
    expect((await A.owner.get('/api/v1/products')).body.data[0]).toMatchObject({ active: true, sellable: false }) // not billable while its category is inactive
    await A.call(A.owner, 'post', `/categories/${c.id}/reactivate`)
    expect((await A.owner.get('/api/v1/products')).body.data[0].sellable).toBe(true)
  })
  it('does not allow new products in an inactive category', async () => {
    const { A, cat } = await world()
    const c = await cat(A); await A.call(A.owner, 'post', `/categories/${c.id}/deactivate`)
    const r = await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id })
    expect(r.status).toBe(400)
    expect(r.body.error.fields.categoryId).toMatch(/inactive/)
  })
  it('follows the reassign-first rule on delete', async () => {
    const { A, cat, prod } = await world()
    const from = await cat(A, 'Old'); const to = await cat(A, 'New'); const off = await cat(A, 'Off')
    const p = await prod(A, from.id)
    const blocked = await A.call(A.owner, 'delete', `/categories/${from.id}`)
    expect(blocked.status).toBe(409)
    expect(blocked.body.error).toMatchObject({ code: 'IN_USE', fields: { productCount: 1 } })
    await A.call(A.owner, 'post', `/categories/${off.id}/deactivate`)
    expect((await A.call(A.owner, 'delete', `/categories/${from.id}?reassignTo=${from.id}`)).status).toBe(400)
    expect((await A.call(A.owner, 'delete', `/categories/${from.id}?reassignTo=${off.id}`)).status).toBe(400)
    expect((await A.call(A.owner, 'delete', `/categories/${from.id}?reassignTo=${'d'.repeat(24)}`)).status).toBe(400)
    const ok = await A.call(A.owner, 'delete', `/categories/${from.id}?reassignTo=${to.id}`)
    expect(ok.body.data).toEqual({ removed: true, reassignedProducts: 1 })
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.categoryId).toBe(to.id)
    expect((await A.call(A.owner, 'delete', `/categories/${to.id}`)).status).toBe(409)
    expect((await A.call(A.owner, 'delete', `/categories/${off.id}`)).status).toBe(200) // empty category: plain delete
  })
  it('needs products.manage to write but any member can read', async () => {
    const { A } = await world()
    expect((await A.call(A.agents.viewer, 'post', '/categories', { name: 'X' })).status).toBe(403)
    expect((await A.call(A.agents.manage, 'post', '/categories', { name: 'X' })).status).toBe(201)
    expect((await A.agents.viewer.get('/api/v1/categories')).status).toBe(200)
  })
})

describe('products', () => {
  it('creates a product and never defaults the GST rate', async () => {
    const { A, cat } = await world()
    const c = await cat(A)
    const p = (await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id })).body.data
    expect(p).toMatchObject({ name: 'Ultratech Cement 50kg', unit: 'Bag', sellingRatePaise: 42000, gstRateBp: null, gstConfigured: false, hsn: null, active: true, sellable: true, version: 0, image: null })
    expect(p.category).toEqual({ id: c.id, name: 'Cement', active: true })
    expect(p.stock).toBeNull() // inventory is off by default: no stock fields at all
    A.business.inventory = { enabled: true } // the owner turns stock tracking on (plan includes inventory)
    expect((await A.call(A.owner, 'get', `/products/${p.id}`)).body.data.stock).toEqual({ qtyMilli: 0, lowStockMilli: 0 })
    const zero = (await A.call(A.owner, 'post', '/products', { ...sample, name: 'Exempt item', categoryId: c.id, gstRateBp: 0, hsn: '2523' })).body.data
    expect(zero).toMatchObject({ gstRateBp: 0, gstConfigured: true, hsn: '2523' }) // 0% is a real, explicit rate
  })
  it('validates every field strictly', async () => {
    const { A, cat } = await world()
    const c = await cat(A)
    const bad = [
      { name: '' }, { unit: '' }, { sellingRatePaise: -1 }, { sellingRatePaise: 10.5 }, { sellingRatePaise: '100' }, { sellingRatePaise: 2_000_000_000 },
      { gstRateBp: 10001 }, { gstRateBp: -1 }, { gstRateBp: 18.5 }, { gstRateBp: '18' }, { hsn: '12' }, { hsn: '12345' }, { hsn: 'ABCD' },
      { categoryId: 'nope' }, { description: 'x'.repeat(501) }, { active: 'yes' }, { stock: { qtyMilli: 5 } }, { version: 3 }, { id: 'x' },
    ]
    for (const over of bad) {
      const r = await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id, ...over })
      expect(r.status, JSON.stringify(over)).toBe(400)
    }
    expect((await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id, hsn: '252310', gstRateBp: 1800 })).status).toBe(201)
    expect((await A.call(A.owner, 'post', '/products', { ...sample, name: 'Eight', categoryId: c.id, hsn: '25232900' })).status).toBe(201)
  })
  it('blocks duplicate names case-insensitively and allows the same name in another business', async () => {
    const { A, B, cat, prod } = await world()
    const c = await cat(A); const cb = await cat(B)
    await prod(A, c.id)
    const dup = await A.call(A.owner, 'post', '/products', { ...sample, name: 'ultratech   CEMENT 50KG', categoryId: c.id })
    expect(dup.status).toBe(409)
    expect((await B.call(B.owner, 'post', '/products', { ...sample, categoryId: cb.id })).status).toBe(201)
  })
  it('requires tax.manage, and a plan with GST, to set tax fields', async () => {
    const { A, cat } = await world()
    const c = await cat(A)
    const withTax = { ...sample, categoryId: c.id, hsn: '2523', gstRateBp: 2800 }
    expect((await A.call(A.agents.manage, 'post', '/products', withTax)).status).toBe(403)
    expect((await A.call(A.agents.manage, 'post', '/products', { ...sample, categoryId: c.id })).status).toBe(201) // no tax fields: fine
    expect((await A.call(A.agents.tax, 'post', '/products', { ...withTax, name: 'Taxed' })).status).toBe(201)
    const id = (await A.owner.get('/api/v1/products?search=taxed')).body.data[0]
    expect((await A.call(A.agents.manage, 'patch', `/products/${id.id}`, { version: id.version, gstRateBp: 500 })).status).toBe(403)
  })
  it('locks tax fields when the plan has no GST feature, but still lets them be cleared', async () => {
    const { A, cat } = await world({ plan: { features: { gst: false, productImages: true, inventory: true } } })
    const c = await cat(A)
    const r = await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id, gstRateBp: 1800 })
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('FEATURE_NOT_IN_PLAN')
    const p = (await A.call(A.owner, 'post', '/products', { ...sample, categoryId: c.id, gstRateBp: null, hsn: null })).body.data
    expect(p.gstRateBp).toBeNull()
  })
  it('enforces the plan product limit on the server', async () => {
    const { A, cat, prod } = await world({ plan: { limits: { maxProducts: 2, maxStaff: 5, maxBillsPerMonth: null, maxImageStorageMb: 50 } } })
    const c = await cat(A)
    await prod(A, c.id, { name: 'One' }); await prod(A, c.id, { name: 'Two' })
    const r = await A.call(A.owner, 'post', '/products', { ...sample, name: 'Three', categoryId: c.id })
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('PLAN_LIMIT_REACHED')
    const ent = (await A.owner.get('/api/v1/entitlements')).body.data
    expect(JSON.stringify(ent)).toMatch(/maxProducts/)
  })
  it('is read-only when the subscription has ended', async () => {
    const { h, A, cat, prod } = await world()
    const c = await cat(A); await prod(A, c.id)
    const sub = h.repos.state.subscriptions.find((s) => s.businessId === A.business.id)
    sub.expiresAt = new Date(h.time.t - 30 * 86_400_000); sub.graceUntil = new Date(h.time.t - 20 * 86_400_000)
    expect((await A.owner.get('/api/v1/products')).body.data).toHaveLength(1)
    expect((await A.call(A.owner, 'post', '/products', { ...sample, name: 'Late', categoryId: c.id })).status).toBe(403)
    expect((await A.call(A.owner, 'post', '/categories', { name: 'Late' })).status).toBe(403)
  })
  it('uses optimistic versions, keeps unrelated fields, and protects against lost updates', async () => {
    const { A, cat, prod } = await world()
    const c = await cat(A)
    const p = await prod(A, c.id, { hsn: '2523', gstRateBp: 2800, description: 'Grey' })
    const a = await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, sellingRatePaise: 43000 })
    expect(a.status).toBe(200)
    expect(a.body.data).toMatchObject({ sellingRatePaise: 43000, gstRateBp: 2800, hsn: '2523', description: 'Grey', version: 1 }) // tax config preserved
    const stale = await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, unit: 'Kg' })
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('STALE_VERSION')
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.unit).toBe('Bag')
    expect((await A.call(A.owner, 'patch', `/products/${p.id}`, { sellingRatePaise: 1 })).status).toBe(400) // version is required
    expect((await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 1 })).status).toBe(400) // nothing to change
    expect((await A.call(A.owner, 'patch', `/products/${'c'.repeat(24)}`, { version: 0, unit: 'Kg' })).status).toBe(404)
  })
  it('renames with a duplicate check and moves only to an active category of the same business', async () => {
    const { A, cat, prod } = await world()
    const c1 = await cat(A, 'One'); const c2 = await cat(A, 'Two'); const off = await cat(A, 'Off')
    await A.call(A.owner, 'post', `/categories/${off.id}/deactivate`)
    const p = await prod(A, c1.id, { name: 'Alpha' }); await prod(A, c1.id, { name: 'Beta' })
    expect((await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, name: 'BETA' })).status).toBe(409)
    expect((await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, categoryId: off.id })).status).toBe(400)
    const moved = await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, categoryId: c2.id, name: 'Alpha Plus' })
    expect(moved.body.data).toMatchObject({ categoryId: c2.id, name: 'Alpha Plus' })
    expect((await A.owner.get('/api/v1/products?search=alpha%20plus')).body.data).toHaveLength(1)
  })
  it('lists with search, category and status filters and pagination', async () => {
    const { A, cat, prod } = await world()
    const c1 = await cat(A, 'Cement'); const c2 = await cat(A, 'Steel')
    for (let i = 1; i <= 11; i += 1) await prod(A, c1.id, { name: `Cement grade ${String(i).padStart(2, '0')}` })
    const tmt = await prod(A, c2.id, { name: 'TMT Bar 12mm', unit: 'Kg' })
    await A.call(A.owner, 'post', `/products/${tmt.id}/deactivate`)
    const p1 = (await A.owner.get('/api/v1/products?pageSize=8')).body
    expect(p1.meta).toEqual({ page: 1, pageSize: 8, total: 12 })
    expect(p1.data.map((x) => x.name)[0]).toBe('Cement grade 01')
    expect((await A.owner.get('/api/v1/products?pageSize=8&page=2')).body.data).toHaveLength(4)
    expect((await A.owner.get('/api/v1/products?search=GRADE 1')).body.meta.total).toBe(2) // 10, 11
    expect((await A.owner.get(`/api/v1/products?categoryId=${c2.id}`)).body.data.map((x) => x.name)).toEqual(['TMT Bar 12mm'])
    expect((await A.owner.get('/api/v1/products?active=false')).body.data.map((x) => x.name)).toEqual(['TMT Bar 12mm'])
    expect((await A.owner.get('/api/v1/products?search=.*')).body.data).toEqual([]) // regex characters are literal
    expect((await A.owner.get('/api/v1/products?pageSize=101')).status).toBe(400)
    expect((await A.owner.get('/api/v1/products?sort=x')).status).toBe(400)
  })
  it('deactivates and reactivates idempotently, and deletes', async () => {
    const { A, cat, prod } = await world()
    const p = await prod(A, (await cat(A)).id)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/deactivate`)).body.data.active).toBe(false)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/deactivate`)).body.data.active).toBe(false)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/reactivate`)).body.data.active).toBe(true)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/deactivate`, { version: 99 })).status).toBe(409)
    expect((await A.call(A.owner, 'delete', `/products/${p.id}`)).body.data).toEqual({ removed: true })
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).status).toBe(404)
    expect((await A.call(A.owner, 'delete', `/products/${p.id}`)).status).toBe(404)
  })
  it('refuses to delete a product that later modules say is in use', async () => {
    const { h, A, cat, prod } = await world()
    const p = await prod(A, (await cat(A)).id)
    h.deps.productGuards.push(async (_b, id) => (id === p.id ? 'This product appears on saved bills. Deactivate it instead.' : null))
    const r = await A.call(A.owner, 'delete', `/products/${p.id}`)
    expect(r.status).toBe(409)
    expect(r.body.error.message).toMatch(/saved bills/)
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).status).toBe(200)
  })
  it('writes audit entries with field names only', async () => {
    const { h, A, cat, prod } = await world()
    const p = await prod(A, (await cat(A)).id, { description: 'secret-ish text' })
    await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, sellingRatePaise: 1 })
    const entries = h.repos.state.audit.filter((e) => e.businessId === A.business.id && e.action.startsWith('product.'))
    expect(entries.map((e) => e.action)).toEqual(['product.create', 'product.update'])
    expect(entries[1].metadata).toEqual({ fields: ['sellingRatePaise'] })
    expect(JSON.stringify(entries)).not.toMatch(/secret-ish/)
  })
  it('counts products in the plan usage', async () => {
    const { h, A, cat, prod } = await world()
    await prod(A, (await cat(A)).id)
    expect((await h.deps.usage.forBusiness(A.business.id)).maxProducts).toBe(1)
  })
})

const sales = { rows: [], seen: [] }
const salesHistory = { async productBillCounts(businessId, { since }) { sales.seen.push({ businessId, since }); return sales.rows } }

describe('Frequently Sold', () => {
  it('is empty with no bill history and never invents a list', async () => {
    const { A, cat, prod } = await world(undefined, { extraDeps: { salesHistory: undefined } }) // no bills module wired
    await prod(A, (await cat(A)).id)
    expect((await A.owner.get('/api/v1/products/frequently-sold')).body).toEqual({ data: [], meta: { windowDays: 30, source: 'NO_BILL_HISTORY' } })
  })
  it('is empty for a business that has not made any bills yet', async () => {
    const { A, cat, prod } = await world()
    await prod(A, (await cat(A)).id)
    expect((await A.owner.get('/api/v1/products/frequently-sold')).body).toEqual({ data: [], meta: { windowDays: 30, source: 'BILLS' } })
  })
  it('ranks by distinct bills from this business history only, skipping inactive and unsellable products', async () => {
    const { h, A, B, cat, prod } = await world(undefined, { extraDeps: { salesHistory } })
    const c = await cat(A); const off = await cat(A, 'Off')
    const a = await prod(A, c.id, { name: 'A item' }); const b = await prod(A, c.id, { name: 'B item' }); const d = await prod(A, off.id, { name: 'D item' }); const e = await prod(A, c.id, { name: 'E item' })
    await A.call(A.owner, 'post', `/categories/${off.id}/deactivate`)
    await A.call(A.owner, 'post', `/products/${e.id}/deactivate`)
    sales.rows = [{ productId: a.id, billCount: 3, nameKey: 'a item' }, { productId: b.id, billCount: 9, nameKey: 'b item' }, { productId: d.id, billCount: 20, nameKey: 'd item' }, { productId: e.id, billCount: 15, nameKey: 'e item' }, { productId: 'f'.repeat(24), billCount: 50, nameKey: 'gone' }]
    const r = (await A.owner.get('/api/v1/products/frequently-sold')).body
    expect(r.data.map((x) => x.name)).toEqual(['B item', 'A item'])
    expect(r.meta.source).toBe('BILLS')
    expect(sales.seen.at(-1)).toMatchObject({ businessId: A.business.id })
    expect(sales.seen.at(-1).since).toBe(h.time.t - 30 * 86_400_000)
    expect(B.business.id).not.toBe(sales.seen.at(-1).businessId)
  })
  it('ranking ignores thin history and breaks ties stably', () => {
    const rows = [{ productId: '2', billCount: 5, nameKey: 'b' }, { productId: '1', billCount: 5, nameKey: 'a' }, { productId: '3', billCount: 1, nameKey: 'c' }, { productId: '4', billCount: 7, nameKey: 'd' }]
    expect(rankFrequentlySold(rows).map((r) => r.productId)).toEqual(['4', '1', '2'])
    expect(rankFrequentlySold(rows, { limit: 1 })).toHaveLength(1)
  })
})

describe('tenant isolation for the catalogue', () => {
  it('Tenant A cannot read, change, deactivate, delete or reference Tenant B categories and products', async () => {
    const { A, B, cat, prod } = await world()
    const ca = await cat(A, 'Shared name'); const cb = await cat(B, 'Shared name')
    const pa = await prod(A, ca.id, { name: 'Widget' }); const pb = await prod(B, cb.id, { name: 'Widget' }) // same names across tenants are fine
    const missing = 'f'.repeat(24)
    for (const [method, url, body] of [
      ['get', `/products/${pb.id}`], ['patch', `/products/${pb.id}`, { version: 0, unit: 'Kg' }], ['post', `/products/${pb.id}/deactivate`], ['delete', `/products/${pb.id}`],
      ['patch', `/categories/${cb.id}`, { name: 'Hijack' }], ['post', `/categories/${cb.id}/deactivate`],
    ]) {
      const r = await A.call(A.owner, method, url, body)
      const m = await A.call(A.owner, method, url.replace(pb.id, missing).replace(cb.id, missing), body)
      expect(r.status, `${method} ${url}`).toBe(404)
      expect(r.body.error.message).toBe(m.body.error.message) // identical to a missing id
    }
    expect((await A.call(A.owner, 'delete', `/categories/${ca.id}?reassignTo=${cb.id}`)).status).toBe(400) // B's category is not a valid target
    await A.call(A.owner, 'delete', `/products/${pa.id}`)
    expect((await A.call(A.owner, 'delete', `/categories/${ca.id}?reassignTo=${cb.id}`)).status).toBe(400) // still rejected when nothing needs moving
    expect((await A.call(A.owner, 'delete', `/categories/${ca.id}`)).status).toBe(200)
    const foreign = await A.call(A.owner, 'post', '/products', { ...sample, name: 'Cross', categoryId: cb.id })
    expect(foreign.status).toBe(400)
    expect((await B.owner.get(`/api/v1/products/${pb.id}`)).body.data).toMatchObject({ name: 'Widget', unit: 'Bag', version: 0, active: true })
    expect((await B.owner.get('/api/v1/categories')).body.data).toHaveLength(1)
  })
  it('foreign category ids fail on create, update and reassignment', async () => {
    const { A, B, cat, prod } = await world()
    const ca = await cat(A, 'Mine'); const ca2 = await cat(A, 'Mine 2'); const cb = await cat(B, 'Theirs')
    const p = await prod(A, ca.id)
    await prod(A, ca2.id, { name: 'Other' })
    expect((await A.call(A.owner, 'patch', `/products/${p.id}`, { version: 0, categoryId: cb.id })).status).toBe(400)
    expect((await A.call(A.owner, 'delete', `/categories/${ca2.id}?reassignTo=${cb.id}`)).status).toBe(400)
    expect((await A.owner.get(`/api/v1/products?categoryId=${cb.id}`)).body.data).toEqual([])
  })
  it('lists, searches and counts never include another business', async () => {
    const { A, B, cat, prod } = await world()
    await prod(A, (await cat(A)).id, { name: 'Alpha bolt' }); await prod(B, (await cat(B)).id, { name: 'Beta bolt' })
    expect((await A.owner.get('/api/v1/products?search=bolt')).body.data.map((x) => x.name)).toEqual(['Alpha bolt'])
    expect((await A.owner.get('/api/v1/products')).body.meta.total).toBe(1)
    expect((await A.owner.get('/api/v1/categories')).body.data[0].productCount).toBe(1)
    expect((await A.call(A.owner, 'post', '/products', { ...sample, categoryId: (await A.owner.get('/api/v1/categories')).body.data[0].id, businessId: B.business.id })).status).toBe(400)
  })
})

describe('query builders', () => {
  const docs = [{ nameKey: 'cement grade 1', categoryId: 'c1', active: true }, { nameKey: 'tmt bar', categoryId: 'c2', active: false }]
  const run = (f) => docs.filter((d) => new Query(f).test(d)).map((d) => d.nameKey)
  it('normalises names', () => {
    expect(cleanName('  a   b ')).toBe('a b')
    expect(nameKey('  Ultra   TECH ')).toBe('ultra tech')
  })
  it('builds literal, combined filters', () => {
    expect(run(productFilter({ search: 'GRADE' }))).toEqual(['cement grade 1'])
    expect(run(productFilter({ active: false }))).toEqual(['tmt bar'])
    expect(run(productFilter({ categoryId: 'c1', active: true }))).toEqual(['cement grade 1'])
    expect(run(productFilter({ search: '.*' }))).toEqual([])
    expect(productFilter({})).toEqual({})
  })
})
