import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { summarizeStock, hashRequest } from './inventory.queries.js'
import { createStockLedger } from './stock.ledger.js'

const isDup = (err) => err?.code === 11000
const KEY_FIELD = 'Idempotency-Key'

export function createInventoryService(deps) {
  const { products, stockMovements, businesses, audit, uow, clock } = deps
  const ledger = createStockLedger({ products, stockMovements, clock })
  const now = () => clock.now()

  const record = (actor, entry, opts) =>
    audit.record({ at: new Date(now()), actorUserId: actor.userId, actorRole: actor.role, businessId: actor.businessId, outcome: 'SUCCESS', requestId: actor.requestId ?? null, ip: truncateIp(actor.ip), metadata: {}, ...entry }, opts)
  const scopeOf = (actor) => ({ businessId: actor.businessId, actorUserId: actor.userId, inventory: actor.inventory })

  // Reads need the plan feature (route middleware checks it too). Writes also need the owner's switch.
  const assertPlan = (actor) => { if (!actor.inventory?.planAllows) throw errors.featureLocked('inventory') }
  const assertActive = (actor) => {
    assertPlan(actor)
    if (!actor.inventory.enabled) throw errors.inventoryDisabled()
  }

  const movementView = (m, product) => ({
    id: m.id, productId: m.productId, product: product ? { id: product.id, name: product.name, unit: product.unit } : undefined,
    type: m.type, deltaMilli: m.deltaMilli, beforeMilli: m.beforeMilli, afterMilli: m.afterMilli, unit: m.unit,
    refType: m.refType, refId: m.refId, reason: m.reason, note: m.note, actorUserId: m.actorUserId, at: m.at,
  })
  const withProducts = async (actor, items) => {
    const found = await products.findManyByIds(actor.businessId, items.map((m) => m.productId))
    const byId = new Map(found.map((p) => [p.id, p]))
    return items.map((m) => movementView(m, byId.get(m.productId)))
  }

  // One manual stock change (stock-in, adjust, opening), exactly once per Idempotency-Key.
  //   replay: same key + same request -> the stored movement; same key + different request -> IDEMPOTENCY_MISMATCH.
  async function manual(actor, { kind, auditAction, opKey, body, delta, type, reason, mismatch }) {
    assertActive(actor)
    const hash = hashRequest({ kind, ...body })
    const replay = (m) => {
      if (m.requestHash !== hash) throw mismatch()
      return { data: movementView(m), replayed: true }
    }
    const existing = await stockMovements.findByOpKey(actor.businessId, opKey)
    if (existing) return replay(existing)
    if (!(await products.findById(actor.businessId, body.productId))) throw errors.validation({ productId: 'This product was not found in your business.' })
    try {
      const out = await uow.run(async (session) => {
        const again = await stockMovements.findByOpKey(actor.businessId, opKey, { session }) // a retried transaction may find the winner's row
        if (again) return { replay: again }
        if (kind === 'opening' && (await stockMovements.countForProduct(actor.businessId, body.productId, { session })) > 0) {
          throw errors.conflict('This product already has stock history, so an opening balance can no longer be set. Use a stock-in or an adjustment.')
        }
        const m = await ledger.move(scopeOf(actor), { productId: body.productId, deltaMilli: delta, type, refType: 'MANUAL', opKey, requestHash: hash, reason: reason ?? null, note: body.note ?? null }, { session })
        await record(actor, { action: auditAction, targetType: 'Product', targetId: body.productId, metadata: { fields: Object.keys(body) } }, { session })
        return { movement: m }
      })
      if (out.replay) return replay(out.replay)
      return { data: movementView(out.movement), replayed: false }
    } catch (err) {
      if (isDup(err)) {
        const winner = await stockMovements.findByOpKey(actor.businessId, opKey) // two identical requests raced; the unique opKey picked one
        if (winner) return replay(winner)
      }
      throw err
    }
  }

  const needKey = (key) => {
    const r = key === undefined ? null : /^[A-Za-z0-9_-]{8,64}$/.test(String(key).trim())
    if (!r) throw errors.validation({ [KEY_FIELD]: `${KEY_FIELD} header is required (8 to 64 letters, digits, "-" or "_"; a UUID is ideal).` })
    return String(key).trim()
  }

  return {
    ledger,

    // ---- settings (owner) ----
    getSettings(actor) {
      const i = actor.inventory
      return { enabled: i.enabled, allowNegativeStock: i.allowNegativeStock, lowStockDefaultMilli: i.lowStockDefaultMilli, planIncludesInventory: i.planAllows, active: i.active }
    },
    async updateSettings(actor, patch) {
      if (patch.enabled === true) assertPlan(actor) // cannot switch on what the plan does not include
      const next = { enabled: actor.inventory.enabled, allowNegativeStock: actor.inventory.allowNegativeStock, lowStockDefaultMilli: actor.inventory.lowStockDefaultMilli, ...patch }
      await uow.run(async (session) => {
        await businesses.update(actor.businessId, { inventory: next }, { session })
        await record(actor, { action: 'settings.inventory.update', targetType: 'Business', targetId: actor.businessId, metadata: { fields: Object.keys(patch) } }, { session })
      })
      return this.getSettings({ ...actor, inventory: { ...actor.inventory, ...next, active: next.enabled && actor.inventory.planAllows } })
    },

    // ---- writes ----
    opening(actor, body) {
      return manual(actor, { kind: 'opening', auditAction: 'stock.opening', opKey: `opening:${body.productId}`, body, delta: body.qtyMilli, type: 'OPENING', mismatch: () => errors.conflict('An opening balance was already recorded for this product with a different quantity.') })
    },
    stockIn(actor, body, key) {
      const k = needKey(key)
      return manual(actor, { kind: 'in', auditAction: 'stock.in', opKey: `in:${k}`, body, delta: body.qtyMilli, type: 'STOCK_IN', mismatch: errors.idempotencyMismatch })
    },
    adjust(actor, body, key) {
      const k = needKey(key)
      return manual(actor, { kind: 'adjust', auditAction: 'stock.adjust', opKey: `adjust:${k}`, body, delta: body.deltaMilli, type: 'ADJUST', reason: body.reason, mismatch: errors.idempotencyMismatch })
    },
    async setLowStock(actor, id, { lowStockMilli }) {
      assertPlan(actor)
      const p = await products.setLowStock(actor.businessId, id, lowStockMilli)
      if (!p) throw errors.notFound('Product not found.')
      await record(actor, { action: 'product.lowStock', targetType: 'Product', targetId: id, metadata: { fields: ['lowStockMilli'] } })
      return { productId: p.id, qtyMilli: p.stock.qtyMilli, lowStockMilli: p.stock.lowStockMilli }
    },

    // ---- reads ----
    async summary(actor) {
      assertPlan(actor)
      if (!actor.inventory.enabled) return { enabled: false }
      const rows = await products.stockRows(actor.businessId)
      return { enabled: true, allowNegativeStock: actor.inventory.allowNegativeStock, lowStockDefaultMilli: actor.inventory.lowStockDefaultMilli, ...summarizeStock(rows, actor.inventory.lowStockDefaultMilli) }
    },
    async listMovements(actor, query) {
      assertPlan(actor)
      if (query.productId && !(await products.findById(actor.businessId, query.productId))) throw errors.notFound('Product not found.')
      const { items, total } = await stockMovements.list(actor.businessId, query)
      return { data: await withProducts(actor, items), meta: { page: query.page, pageSize: query.pageSize, total } }
    },
    async productHistory(actor, id, query) {
      assertPlan(actor)
      const p = await products.findById(actor.businessId, id)
      if (!p) throw errors.notFound('Product not found.')
      const { items, total } = await stockMovements.list(actor.businessId, { ...query, productId: p.id })
      return { data: items.map((m) => movementView(m)), meta: { page: query.page, pageSize: query.pageSize, total, product: { id: p.id, name: p.name, unit: p.unit, qtyMilli: p.stock.qtyMilli } } }
    },
  }
}
