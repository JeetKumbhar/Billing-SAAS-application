import mongoose from 'mongoose'
import { describe, expect, it } from 'vitest'
import { trustFilter } from '../src/lib/trust.js'
import { tenantFilter } from '../src/lib/tenant.js'
import { Product } from '../src/modules/catalogue/product.model.js'
import { classifyStock, hashRequest, movementFilter, summarizeStock } from '../src/modules/inventory/inventory.queries.js'
import { stockMovementRepository } from '../src/modules/inventory/stock.repository.js'
import { createStockLedger } from '../src/modules/inventory/stock.ledger.js'
import { StockMovement } from '../src/modules/inventory/stockMovement.model.js'
import { HDR, createHarness } from './support/harness.js'
import { tenantOf } from './support/tenants.js'

const KEY = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`
const sample = { unit: 'Bag', sellingRatePaise: 42000 }

async function world(opts = {}) {
  const h = await createHarness()
  const A = await tenantOf(h, 'a', opts.A)
  const B = await tenantOf(h, 'b')
  if (opts.on !== false) { A.business.inventory = { enabled: true, allowNegativeStock: false, lowStockDefaultMilli: 0, ...opts.cfg }; B.business.inventory = { enabled: true } }
  // A staff member who may adjust stock (but not manage products).
  const u = h.make.user({ email: 'adjuster-a@demo.invalid' })
  h.make.membership(u, A.business, { role: 'STAFF', isPrimaryOwner: false, permissions: { 'inventory.adjust': true } })
  A.agents.adjuster = h.agent()
  await h.login(A.agents.adjuster, u.email)
  const product = async (T, name = 'Cement', over = {}) => {
    const cat = (await T.call(T.owner, 'post', '/categories', { name: `C-${name}` })).body.data
    return (await T.call(T.owner, 'post', '/products', { ...sample, name, categoryId: cat.id, ...over })).body.data
  }
  const post = (T, agent, url, body, key) => { const r = agent.post(`/api/v1${url}`).set(HDR); if (key) r.set('Idempotency-Key', key); return r.send(body) }
  const ledgerFor = (T) => createStockLedger({ products: h.deps.products, stockMovements: h.deps.stockMovements, clock: h.deps.clock })
  const scope = (T, over = {}) => ({ businessId: T.business.id, actorUserId: T.people.owner.user.id, inventory: { active: true, allowNegativeStock: false, ...over } })
  return { h, A, B, product, post, ledgerFor, scope }
}
const qty = (h, T, id) => h.repos.state.products.find((p) => p.id === id && p.businessId === T.business.id).stock.qtyMilli
const sales = (n, product) => Array.from({ length: n }, (_, i) => ({ productId: product.id, lineNo: i + 1, qtyMilli: 1000 }))

describe('settings and entitlement', () => {
  it('inventory is off by default; anyone can read the setting, only the owner can change it', async () => {
    const { A, B, h } = await world({ on: false })
    const r = await A.agents.viewer.get('/api/v1/settings/inventory')
    expect(r.body.data).toEqual({ enabled: false, allowNegativeStock: false, lowStockDefaultMilli: 0, planIncludesInventory: true, active: false })
    expect((await A.call(A.agents.tax, 'patch', '/settings/inventory', { enabled: true })).status).toBe(403)
    const on = await A.call(A.owner, 'patch', '/settings/inventory', { enabled: true, lowStockDefaultMilli: 5000 })
    expect(on.body.data).toMatchObject({ enabled: true, active: true, lowStockDefaultMilli: 5000, allowNegativeStock: false })
    expect(h.repos.state.businesses.find((b) => b.id === B.business.id).inventory).toBeUndefined() // other business untouched
    for (const bad of [{}, { enabled: 'yes' }, { lowStockDefaultMilli: -1 }, { lowStockDefaultMilli: 1.5 }, { extra: 1 }, { businessId: A.business.id }]) {
      expect((await A.call(A.owner, 'patch', '/settings/inventory', bad)).status).toBe(400)
    }
    const audit = h.repos.state.audit.filter((e) => e.action === 'settings.inventory.update')
    expect(audit).toHaveLength(1)
    expect(audit[0].metadata).toEqual({ fields: ['enabled', 'lowStockDefaultMilli'] })
  })

  it('cannot be switched on when the plan does not include inventory, and every stock route is locked', async () => {
    const { A, product } = await world({ A: { plan: { features: { inventory: false, gst: true, productImages: true, reports: false, whatsapp: false } } }, on: false })
    const p = await product(A)
    expect((await A.call(A.owner, 'patch', '/settings/inventory', { enabled: true })).status).toBe(403)
    A.business.inventory = { enabled: true } // even if the switch were somehow on, the plan still wins
    for (const [m, url, body] of [['get', '/stock/summary'], ['get', '/stock-movements'], ['get', `/products/${p.id}/stock-history`], ['post', '/stock/opening', { productId: p.id, qtyMilli: 1000 }], ['post', '/stock/in', { productId: p.id, qtyMilli: 1000 }], ['post', '/stock/adjust', { productId: p.id, deltaMilli: 1, reason: 'test' }], ['patch', `/products/${p.id}/low-stock`, { lowStockMilli: 1 }]]) {
      const r = await A.call(A.owner, m, url, body)
      expect(r.status, `${m} ${url}`).toBe(403)
      expect(r.body.error.code).toBe('FEATURE_NOT_IN_PLAN')
    }
    expect((await A.call(A.owner, 'get', `/products/${p.id}`)).body.data.stock).toBeNull()
  })

  it('a business with inventory off keeps a normal catalogue, and the ledger does nothing', async () => {
    const { A, h, product, post, ledgerFor, scope } = await world({ on: false })
    const p = await product(A)
    expect(p.stock).toBeNull()
    expect((await A.call(A.owner, 'get', '/products')).body.data[0].stock).toBeNull()
    const r = await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 1000 }, KEY())
    expect(r.status).toBe(409)
    expect(r.body.error.code).toBe('INVENTORY_DISABLED')
    expect((await A.call(A.owner, 'get', '/stock/summary')).body.data).toEqual({ enabled: false })
    const done = await ledgerFor(A).deductForBill(scope(A, { active: false }), 'bill1', sales(1, p))
    expect(done).toEqual([])
    expect(h.repos.state.stockMovements).toHaveLength(0)
    expect(qty(h, A, p.id)).toBe(0)
  })
})

describe('opening, stock-in and adjustments', () => {
  it('records an opening balance once; a retry with the same quantity replays, a different one conflicts', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A)
    const first = await post(A, A.agents.adjuster, '/stock/opening', { productId: p.id, qtyMilli: 50_000 })
    expect(first.status).toBe(201)
    expect(first.body.data).toMatchObject({ type: 'OPENING', deltaMilli: 50_000, beforeMilli: 0, afterMilli: 50_000, unit: 'Bag', refType: 'MANUAL' })
    const again = await post(A, A.agents.adjuster, '/stock/opening', { productId: p.id, qtyMilli: 50_000 })
    expect(again.status).toBe(200)
    expect(again.headers['idempotent-replayed']).toBe('true')
    expect(again.body.data.id).toBe(first.body.data.id)
    expect((await post(A, A.agents.adjuster, '/stock/opening', { productId: p.id, qtyMilli: 60_000 })).status).toBe(409)
    expect(qty(h, A, p.id)).toBe(50_000)
    expect(h.repos.state.stockMovements).toHaveLength(1)
  })
  it('refuses an opening balance once the product already has other stock history', async () => {
    const { A, product, post } = await world()
    const p = await product(A)
    expect((await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 1000 }, KEY())).status).toBe(201)
    const r = await post(A, A.owner, '/stock/opening', { productId: p.id, qtyMilli: 5000 })
    expect(r.status).toBe(409)
    expect(r.body.error.code).toBe('CONFLICT')
  })

  it('stock-in needs the Idempotency-Key, and the same key never adds stock twice', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A)
    const body = { productId: p.id, qtyMilli: 10_000, note: 'Lorry 1' }
    const none = await post(A, A.owner, '/stock/in', body)
    expect(none.status).toBe(400)
    expect(none.body.error.fields['Idempotency-Key']).toBeTruthy()
    expect((await post(A, A.owner, '/stock/in', body, 'short')).status).toBe(400)
    const key = KEY()
    const one = await post(A, A.owner, '/stock/in', body, key)
    const two = await post(A, A.owner, '/stock/in', { note: 'Lorry 1', qtyMilli: 10_000, productId: p.id }, key) // field order does not matter
    expect([one.status, two.status]).toEqual([201, 200])
    expect(two.body.data.id).toBe(one.body.data.id)
    expect(qty(h, A, p.id)).toBe(10_000)
    const changed = await post(A, A.owner, '/stock/in', { ...body, qtyMilli: 20_000 }, key)
    expect(changed.status).toBe(409)
    expect(changed.body.error.code).toBe('IDEMPOTENCY_MISMATCH')
    expect(qty(h, A, p.id)).toBe(10_000)
  })
  it('the same key on stock-in and on adjust are different operations', async () => {
    const { A, product, post } = await world()
    const p = await product(A)
    const key = KEY()
    expect((await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 5000 }, key)).status).toBe(201)
    expect((await post(A, A.owner, '/stock/adjust', { productId: p.id, deltaMilli: -1000, reason: 'Damaged' }, key)).status).toBe(201)
  })
  it('five identical requests at once create exactly one movement', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A)
    const key = KEY()
    const rs = await Promise.all(Array.from({ length: 5 }, () => post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 3000 }, key)))
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    expect(rs.filter((r) => r.status === 200)).toHaveLength(4)
    expect(qty(h, A, p.id)).toBe(3000)
    expect(h.repos.state.stockMovements).toHaveLength(1)
  })

  it('an adjustment needs a reason and keeps before and after', async () => {
    const { A, product, post } = await world()
    const p = await product(A)
    await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 10_000 }, KEY())
    for (const bad of [{ productId: p.id, deltaMilli: -1000 }, { productId: p.id, deltaMilli: -1000, reason: '  ' }, { productId: p.id, deltaMilli: -1000, reason: 'ab' }, { productId: p.id, deltaMilli: 0, reason: 'Recount' }, { productId: p.id, deltaMilli: 1.5, reason: 'Recount' }, { productId: p.id, deltaMilli: 5, reason: 'x'.repeat(201) }]) {
      expect((await post(A, A.owner, '/stock/adjust', bad, KEY())).status, JSON.stringify(bad)).toBe(400)
    }
    const r = await post(A, A.owner, '/stock/adjust', { productId: p.id, deltaMilli: -2500, reason: 'Broken bags' }, KEY())
    expect(r.body.data).toMatchObject({ type: 'ADJUST', deltaMilli: -2500, beforeMilli: 10_000, afterMilli: 7500, reason: 'Broken bags' })
  })
  it('never drops below zero unless the owner allowed negative stock', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A)
    await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 2000 }, KEY())
    const r = await post(A, A.owner, '/stock/adjust', { productId: p.id, deltaMilli: -3000, reason: 'Recount' }, KEY())
    expect(r.status).toBe(409)
    expect(r.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', fields: { availableMilli: 2000, requestedMilli: 3000, name: 'Cement' } })
    expect(qty(h, A, p.id)).toBe(2000)
    expect(h.repos.state.stockMovements).toHaveLength(1)
    await A.call(A.owner, 'patch', '/settings/inventory', { allowNegativeStock: true })
    const ok = await post(A, A.owner, '/stock/adjust', { productId: p.id, deltaMilli: -3000, reason: 'Recount' }, KEY())
    expect(ok.status).toBe(201)
    expect(ok.body.data.afterMilli).toBe(-1000)
  })

  it('only people with inventory.adjust can write; everyone can read', async () => {
    const { A, product, post } = await world()
    const p = await product(A)
    for (const who of [A.agents.viewer, A.agents.manage, A.agents.tax]) {
      expect((await post(A, who, '/stock/in', { productId: p.id, qtyMilli: 1000 }, KEY())).status).toBe(403)
      expect((await post(A, who, '/stock/adjust', { productId: p.id, deltaMilli: 1, reason: 'test' }, KEY())).status).toBe(403)
      expect((await post(A, who, '/stock/opening', { productId: p.id, qtyMilli: 1000 })).status).toBe(403)
      expect((await who.get('/api/v1/stock/summary')).status).toBe(200)
      expect((await who.get('/api/v1/stock-movements')).status).toBe(200)
    }
    expect((await post(A, A.agents.adjuster, '/stock/in', { productId: p.id, qtyMilli: 1000 }, KEY())).status).toBe(201)
  })
  it('rejects unknown fields and a client-supplied businessId', async () => {
    const { A, B, product, post } = await world()
    const p = await product(A)
    for (const extra of [{ businessId: B.business.id }, { afterMilli: 99 }, { type: 'SALE' }, { opKey: 'x' }]) {
      expect((await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 1000, ...extra }, KEY())).status).toBe(400)
    }
    for (const q of [0, -5, 1.5, '5', null]) expect((await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: q }, KEY())).status).toBe(400)
  })
  it('stops writes when the subscription is read-only but still shows stock', async () => {
    const h = await createHarness()
    const A = await tenantOf(h, 'a', { sub: { expiresAt: new Date(h.time.t - 60 * 86_400_000), graceUntil: new Date(h.time.t - 50 * 86_400_000) } })
    A.business.inventory = { enabled: true }
    const r = await A.owner.post('/api/v1/stock/in').set(HDR).set('Idempotency-Key', KEY()).send({ productId: 'a'.repeat(24), qtyMilli: 1000 })
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await A.owner.get('/api/v1/stock/summary')).status).toBe(200)
  })
})

describe('cross-tenant isolation', () => {
  it('another business product id is refused in the body, the URL and the query, and leaks nothing', async () => {
    const { A, B, product, post, h } = await world()
    const pb = await product(B, 'Secret B item')
    await post(B, B.owner, '/stock/in', { productId: pb.id, qtyMilli: 9000 }, KEY())
    const body = await post(A, A.owner, '/stock/in', { productId: pb.id, qtyMilli: 1000 }, KEY())
    expect(body.status).toBe(400)
    expect(body.body.error.fields.productId).toBeTruthy()
    expect((await post(A, A.owner, '/stock/adjust', { productId: pb.id, deltaMilli: -1000, reason: 'Steal' }, KEY())).status).toBe(400)
    expect((await post(A, A.owner, '/stock/opening', { productId: pb.id, qtyMilli: 1000 })).status).toBe(400)
    const missing = await A.owner.get(`/api/v1/products/${'f'.repeat(24)}/stock-history`)
    const foreign = await A.owner.get(`/api/v1/products/${pb.id}/stock-history`)
    expect(foreign.status).toBe(404)
    expect({ ...foreign.body.error, requestId: 0 }).toEqual({ ...missing.body.error, requestId: 0 })
    expect((await A.owner.get(`/api/v1/stock-movements?productId=${pb.id}`)).status).toBe(404)
    expect((await A.call(A.owner, 'patch', `/products/${pb.id}/low-stock`, { lowStockMilli: 1 })).status).toBe(404)
    expect(qty(h, B, pb.id)).toBe(9000)
  })
  it('lists, summaries and history only ever include the signed-in business', async () => {
    const { A, B, product, post } = await world()
    const pa = await product(A, 'Alpha'); const pb = await product(B, 'Beta')
    await post(A, A.owner, '/stock/in', { productId: pa.id, qtyMilli: 1000 }, KEY())
    await post(B, B.owner, '/stock/in', { productId: pb.id, qtyMilli: 2000 }, KEY())
    const a = (await A.owner.get('/api/v1/stock-movements')).body
    expect(a.meta.total).toBe(1)
    expect(a.data.map((m) => m.product.name)).toEqual(['Alpha'])
    expect((await B.owner.get('/api/v1/stock-movements')).body.data.map((m) => m.product.name)).toEqual(['Beta'])
    const sum = (await A.owner.get('/api/v1/stock/summary')).body.data
    expect(JSON.stringify(sum)).not.toMatch(/Beta/)
  })
  it('the same Idempotency-Key in two businesses is two separate operations', async () => {
    const { A, B, product, post, h } = await world()
    const pa = await product(A, 'Alpha'); const pb = await product(B, 'Beta'); const key = KEY()
    expect((await post(A, A.owner, '/stock/in', { productId: pa.id, qtyMilli: 1000 }, key)).status).toBe(201)
    expect((await post(B, B.owner, '/stock/in', { productId: pb.id, qtyMilli: 1000 }, key)).status).toBe(201)
    expect(qty(h, A, pa.id)).toBe(1000); expect(qty(h, B, pb.id)).toBe(1000)
  })
})

describe('reading stock', () => {
  it('shows history newest first with filters and pagination', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A); const q = await product(A, 'Steel')
    await post(A, A.owner, '/stock/opening', { productId: p.id, qtyMilli: 5000 })
    for (let i = 0; i < 4; i += 1) { h.time.t += 1000; await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 1000 }, KEY()) }
    await post(A, A.owner, '/stock/in', { productId: q.id, qtyMilli: 7000 }, KEY())
    const hist = await A.owner.get(`/api/v1/products/${p.id}/stock-history?pageSize=2&page=1`)
    expect(hist.body.meta).toMatchObject({ total: 5, page: 1, pageSize: 2, product: { id: p.id, name: 'Cement', qtyMilli: 9000 } })
    expect(hist.body.data.map((m) => m.afterMilli)).toEqual([9000, 8000])
    expect((await A.owner.get(`/api/v1/products/${p.id}/stock-history?pageSize=2&page=3`)).body.data.map((m) => m.type)).toEqual(['OPENING'])
    expect((await A.owner.get('/api/v1/stock-movements?type=OPENING')).body.meta.total).toBe(1)
    expect((await A.owner.get(`/api/v1/stock-movements?productId=${q.id}`)).body.meta.total).toBe(1)
    const from = new Date(h.time.t - 1500).toISOString()
    expect((await A.owner.get(`/api/v1/stock-movements?from=${encodeURIComponent(from)}`)).body.meta.total).toBe(3)
    for (const bad of ['type=BOGUS', 'pageSize=500', 'from=yesterday', 'page=0', 'x=1', 'type[$ne]=SALE']) expect((await A.owner.get(`/api/v1/stock-movements?${bad}`)).status, bad).toBe(400)
  })
  it('summarises low and out-of-stock items using product levels, then the business default', async () => {
    const { A, product, post } = await world({ cfg: { lowStockDefaultMilli: 10_000 } })
    const [out, low, okay, custom, inactive] = [await product(A, 'A-out'), await product(A, 'B-low'), await product(A, 'C-ok'), await product(A, 'D-custom'), await product(A, 'E-inactive')]
    await post(A, A.owner, '/stock/in', { productId: low.id, qtyMilli: 10_000 }, KEY()) // at the default level
    await post(A, A.owner, '/stock/in', { productId: okay.id, qtyMilli: 10_001 }, KEY())
    await post(A, A.owner, '/stock/in', { productId: custom.id, qtyMilli: 30_000 }, KEY())
    await A.call(A.owner, 'post', `/products/${inactive.id}/deactivate`, {})
    expect((await A.call(A.agents.viewer, 'patch', `/products/${custom.id}/low-stock`, { lowStockMilli: 40_000 })).status).toBe(403)
    expect((await A.call(A.agents.manage, 'patch', `/products/${custom.id}/low-stock`, { lowStockMilli: 40_000 })).body.data).toEqual({ productId: custom.id, qtyMilli: 30_000, lowStockMilli: 40_000 })
    for (const bad of [-1, 1.5, '3', null]) expect((await A.call(A.agents.manage, 'patch', `/products/${custom.id}/low-stock`, { lowStockMilli: bad })).status).toBe(400)
    const s = (await A.owner.get('/api/v1/stock/summary')).body.data
    expect(s.totals).toEqual({ tracked: 4, outOfStock: 1, lowStock: 2, negative: 0 })
    expect(s.outOfStock.map((i) => i.name)).toEqual(['A-out'])
    expect(s.lowStock.map((i) => i.name)).toEqual(['B-low', 'D-custom'])
    expect(s.lowStock[1]).toMatchObject({ qtyMilli: 30_000, thresholdMilli: 40_000 })
    void out
  })
})

describe('the ledger used by billing (Phase 25)', () => {
  it('never oversells: 10 simultaneous sales of 1 unit against 5 in stock sell exactly 5', async () => {
    const { A, h, product, ledgerFor, scope } = await world()
    const p = await product(A)
    await h.deps.uow.run((session) => ledgerFor(A).move(scope(A), { productId: p.id, deltaMilli: 5000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 'seed' }, { session }))
    const ledger = ledgerFor(A)
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => h.deps.uow.run((session) => ledger.deductForBill(scope(A), `bill${i}`, sales(1, p), { session }))))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
    const failed = results.filter((r) => r.status === 'rejected')
    expect(failed).toHaveLength(5)
    expect(failed.every((r) => r.reason.code === 'INSUFFICIENT_STOCK')).toBe(true)
    expect(qty(h, A, p.id)).toBe(0)
    expect(h.repos.state.stockMovements.filter((m) => m.type === 'SALE')).toHaveLength(5)
  })
  it('a bill that cannot be fully supplied changes nothing (all lines or none)', async () => {
    const { A, h, product, ledgerFor, scope } = await world()
    const [a, b] = [await product(A, 'Alpha'), await product(A, 'Beta')]
    const ledger = ledgerFor(A)
    await h.deps.uow.run(async (session) => {
      await ledger.move(scope(A), { productId: a.id, deltaMilli: 10_000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 's1' }, { session })
      await ledger.move(scope(A), { productId: b.id, deltaMilli: 1000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 's2' }, { session })
    })
    const lines = [{ productId: a.id, lineNo: 1, qtyMilli: 4000 }, { productId: b.id, lineNo: 2, qtyMilli: 2000 }]
    await expect(h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'billX', lines, { session }))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', fields: { name: 'Beta' } })
    expect([qty(h, A, a.id), qty(h, A, b.id)]).toEqual([10_000, 1000])
    expect(h.repos.state.stockMovements).toHaveLength(2)
  })
  it('two lines of the same product are checked against the running balance', async () => {
    const { A, h, product, ledgerFor, scope } = await world()
    const p = await product(A)
    const ledger = ledgerFor(A)
    await h.deps.uow.run((session) => ledger.move(scope(A), { productId: p.id, deltaMilli: 5000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 's1' }, { session }))
    const lines = [{ productId: p.id, lineNo: 1, qtyMilli: 3000 }, { productId: p.id, lineNo: 2, qtyMilli: 3000 }]
    await expect(h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', lines, { session }))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    expect(qty(h, A, p.id)).toBe(5000)
  })
  it('the same bill cannot take stock twice', async () => {
    const { A, h, product, ledgerFor, scope } = await world()
    const p = await product(A)
    const ledger = ledgerFor(A)
    await h.deps.uow.run((session) => ledger.move(scope(A), { productId: p.id, deltaMilli: 9000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 's1' }, { session }))
    await h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', sales(1, p), { session }))
    await expect(h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', sales(1, p), { session }))).rejects.toMatchObject({ code: 11000 })
    expect(qty(h, A, p.id)).toBe(8000)
  })
  it('sells into negative stock only when the business allows it', async () => {
    const { A, h, product, ledgerFor, scope } = await world()
    const p = await product(A)
    const ledger = ledgerFor(A)
    await expect(h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', sales(1, p), { session }))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' }) // nothing in stock at all
    const [m] = await h.deps.uow.run((session) => ledger.deductForBill(scope(A, { allowNegativeStock: true }), 'b2', sales(1, p), { session }))
    expect(m).toMatchObject({ beforeMilli: 0, afterMilli: -1000, type: 'SALE', refType: 'BILL', refId: 'b2' })
    expect((await A.owner.get('/api/v1/stock/summary')).body.data.totals.negative).toBe(1)
  })
  it('rejects non-positive or fractional line quantities', async () => {
    const { A, product, ledgerFor, scope } = await world()
    const p = await product(A)
    for (const qtyMilli of [0, -1, 1.5, '2', NaN]) await expect(ledgerFor(A).deductForBill(scope(A), 'b', [{ productId: p.id, lineNo: 1, qtyMilli }])).rejects.toThrow(/positive whole quantity/)
  })
  it('a void puts the stock back with new rows and keeps the sale in history, and only once', async () => {
    const { A, h, product, ledgerFor, scope, post } = await world()
    const p = await product(A)
    const ledger = ledgerFor(A)
    await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 10_000 }, KEY())
    await h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', [{ productId: p.id, lineNo: 1, qtyMilli: 4000 }, { productId: p.id, lineNo: 2, qtyMilli: 1500 }], { session }))
    expect(qty(h, A, p.id)).toBe(4500)
    const back = await h.deps.uow.run((session) => ledger.returnForBill(scope(A), 'b1', { session }))
    expect(back).toHaveLength(2)
    expect(qty(h, A, p.id)).toBe(10_000)
    expect(await h.deps.uow.run((session) => ledger.returnForBill(scope(A), 'b1', { session }))).toEqual([])
    expect(qty(h, A, p.id)).toBe(10_000)
    const hist = (await A.owner.get(`/api/v1/products/${p.id}/stock-history`)).body.data
    expect(hist.map((m) => m.type).sort()).toEqual(['SALE', 'SALE', 'STOCK_IN', 'VOID_RETURN', 'VOID_RETURN'])
    expect(hist.filter((m) => m.type === 'VOID_RETURN').every((m) => m.reason === 'Bill voided' && m.refId === 'b1')).toBe(true)
  })
  it('a void still restores stock if inventory was switched off after the sale', async () => {
    const { A, h, product, ledgerFor, scope, post } = await world()
    const p = await product(A)
    const ledger = ledgerFor(A)
    await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 3000 }, KEY())
    await h.deps.uow.run((session) => ledger.deductForBill(scope(A), 'b1', sales(1, p), { session }))
    await A.call(A.owner, 'patch', '/settings/inventory', { enabled: false })
    await h.deps.uow.run((session) => ledger.returnForBill(scope(A, { active: false }), 'b1', { session }))
    expect(qty(h, A, p.id)).toBe(3000)
    expect((await A.owner.get(`/api/v1/products/${p.id}/stock-history`)).status).toBe(200) // history stays readable
  })
  it('a void of a bill that never took stock does nothing', async () => {
    const { A, h, ledgerFor, scope } = await world()
    expect(await h.deps.uow.run((session) => ledgerFor(A).returnForBill(scope(A), 'nobill', { session }))).toEqual([])
  })
  it('sales in one business never touch another business stock', async () => {
    const { A, B, h, product, ledgerFor, scope } = await world()
    const pb = await product(B, 'Beta')
    const ledger = ledgerFor(A)
    await expect(h.deps.uow.run((session) => ledger.deductForBill(scope(A, { allowNegativeStock: true }), 'b1', sales(1, pb), { session }))).rejects.toMatchObject({ status: 404 })
    expect(qty(h, B, pb.id)).toBe(0)
  })
})

describe('deleting products that have stock history', () => {
  it('is refused with IN_USE; a product with no movements can still be deleted', async () => {
    const { A, product, post } = await world()
    const used = await product(A, 'Used'); const fresh = await product(A, 'Fresh')
    await post(A, A.owner, '/stock/in', { productId: used.id, qtyMilli: 1000 }, KEY())
    const r = await A.call(A.owner, 'delete', `/products/${used.id}`)
    expect(r.status).toBe(409)
    expect(r.body.error.code).toBe('IN_USE')
    expect((await A.call(A.owner, 'delete', `/products/${fresh.id}`)).status).toBe(200)
    expect((await A.call(A.owner, 'post', `/products/${used.id}/deactivate`, {})).status).toBe(200) // deactivating is the supported route
  })
})

describe('audit and append-only history', () => {
  it('audits stock changes with field names only (never the reason text)', async () => {
    const { A, h, product, post } = await world()
    const p = await product(A)
    await post(A, A.owner, '/stock/in', { productId: p.id, qtyMilli: 5000 }, KEY())
    await post(A, A.owner, '/stock/adjust', { productId: p.id, deltaMilli: -1000, reason: 'Private reason text' }, KEY())
    const entries = h.repos.state.audit.filter((e) => e.action.startsWith('stock.'))
    expect(entries.map((e) => e.action)).toEqual(['stock.in', 'stock.adjust'])
    expect(JSON.stringify(entries)).not.toMatch(/Private reason text/)
    expect(entries[1].metadata.fields).toEqual(['productId', 'deltaMilli', 'reason'])
  })
  it('exposes no update or delete on the repository', () => {
    expect(Object.keys(stockMovementRepository).sort()).toEqual(['countForProduct', 'create', 'findByOpKey', 'findByRef', 'list', 'sumsByProduct'])
  })
  it('the model refuses every update and delete path', async () => {
    const b = new mongoose.Types.ObjectId()
    const f = { businessId: b, _id: new mongoose.Types.ObjectId() }
    for (const run of [
      () => StockMovement.updateOne(f, { $set: { deltaMilli: 1 } }),
      () => StockMovement.updateMany(f, { $set: { deltaMilli: 1 } }),
      () => StockMovement.findOneAndUpdate(f, { $set: { deltaMilli: 1 } }),
      () => StockMovement.replaceOne(f, { deltaMilli: 1 }),
      () => StockMovement.deleteOne(f),
      () => StockMovement.deleteMany(f),
      () => StockMovement.findOneAndDelete(f),
    ]) await expect(run()).rejects.toThrow(/append-only/)
    const doc = StockMovement.hydrate({ _id: f._id, businessId: b, productId: b, type: 'ADJUST', deltaMilli: 5, beforeMilli: 0, afterMilli: 5, refType: 'MANUAL', opKey: 'x', at: new Date() })
    doc.deltaMilli = 99
    await expect(doc.save()).rejects.toThrow(/append-only/)
    await expect(doc.deleteOne()).rejects.toThrow(/append-only/)
  })
})

describe('pure helpers', () => {
  it('classifies stock', () => {
    expect(classifyStock({ qtyMilli: 0, lowStockMilli: 5 }, 9).status).toBe('OUT')
    expect(classifyStock({ qtyMilli: -1, lowStockMilli: 0 }, 0).status).toBe('OUT')
    expect(classifyStock({ qtyMilli: 5, lowStockMilli: 5 }, 9)).toEqual({ status: 'LOW', thresholdMilli: 5 })
    expect(classifyStock({ qtyMilli: 6, lowStockMilli: 5 }, 9).status).toBe('OK') // the product level wins over the default
    expect(classifyStock({ qtyMilli: 9, lowStockMilli: 0 }, 9).status).toBe('LOW')
    expect(classifyStock({ qtyMilli: 1, lowStockMilli: 0 }, 0).status).toBe('OK') // no alert level anywhere: never LOW
  })
  it('caps the lists but not the totals', () => {
    const rows = Array.from({ length: 70 }, (_, i) => ({ id: String(i), name: `p${String(i).padStart(2, '0')}`, unit: 'Nos', qtyMilli: 0, lowStockMilli: 0 }))
    const s = summarizeStock(rows, 0, { listLimit: 50 })
    expect(s.totals.outOfStock).toBe(70)
    expect(s.outOfStock).toHaveLength(50)
    expect(s.truncated).toBe(true)
  })
  it('hashes the same request the same way, whatever the field order', () => {
    expect(hashRequest({ a: 1, b: { c: 2, d: 3 } })).toBe(hashRequest({ b: { d: 3, c: 2 }, a: 1 }))
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }))
    expect(hashRequest({ kind: 'in', qty: 1 })).not.toBe(hashRequest({ kind: 'adjust', qty: 1 }))
  })
  it('builds the movement filter from trusted values only', () => {
    expect(movementFilter({})).toEqual({})
    const d = new Date()
    expect(movementFilter({ productId: 'p', type: 'SALE', from: d, to: d })).toEqual({ productId: 'p', type: 'SALE', at: { $gte: d, $lte: d } })
  })
})

describe('database filters survive sanitizeFilter (no database needed)', () => {
  it('casts the conditional stock update and the movement list filter', () => {
    mongoose.set('sanitizeFilter', true); mongoose.set('strictQuery', true)
    const id = 'a'.repeat(24)
    const q = Product.findOne(trustFilter(tenantFilter(id, { _id: id, 'stock.qtyMilli': { $gte: 5000 } })))
    q._castConditions()
    expect(q.error()).toBeFalsy()
    expect(q.getFilter()['stock.qtyMilli'].$gte).toBe(5000)
    const m = StockMovement.find(trustFilter(tenantFilter(id, movementFilter({ productId: id, type: 'SALE', from: new Date(), to: new Date() }))))
    m._castConditions()
    expect(m.error()).toBeFalsy()
  })
})
