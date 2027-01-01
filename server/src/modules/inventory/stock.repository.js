import { isObjectId, tenantFilter, tenantPipeline } from '../../lib/tenant.js'
import { trustFilter } from '../../lib/trust.js'
import { movementFilter } from './inventory.queries.js'
import { StockMovement } from './stockMovement.model.js'

const toMovement = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return {
    id: String(o._id), businessId: String(o.businessId), productId: String(o.productId), type: o.type, deltaMilli: o.deltaMilli,
    beforeMilli: o.beforeMilli, afterMilli: o.afterMilli, unit: o.unit ?? null, refType: o.refType, refId: o.refId ?? null, opKey: o.opKey,
    requestHash: o.requestHash ?? null, reason: o.reason ?? null, note: o.note ?? null, actorUserId: o.actorUserId ? String(o.actorUserId) : null, at: o.at,
  }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})
const inSession = (q, opts) => (opts?.session ? q.session(opts.session) : q)

// Insert and read only. There is deliberately no update or remove here (and the model refuses them too).
export const stockMovementRepository = {
  async create(businessId, data, opts) {
    const [doc] = await StockMovement.create([{ ...data, businessId }], sess(opts))
    return toMovement(doc)
  },
  async findByOpKey(businessId, opKey, opts) {
    return toMovement(await inSession(StockMovement.findOne(tenantFilter(businessId, { opKey })), opts))
  },
  async findByRef(businessId, refType, refId, type, opts) {
    const docs = await inSession(StockMovement.find(tenantFilter(businessId, { refType, refId: String(refId), type })).sort({ _id: 1 }), opts)
    return docs.map(toMovement)
  },
  async countForProduct(businessId, productId, opts) {
    if (!isObjectId(productId)) return 0
    return inSession(StockMovement.countDocuments(tenantFilter(businessId, { productId })), opts)
  },
  async list(businessId, { productId, type, from, to, page = 1, pageSize = 20 } = {}) {
    if (productId !== undefined && !isObjectId(productId)) return { items: [], total: 0 }
    const filter = trustFilter(tenantFilter(businessId, movementFilter({ productId, type, from, to })))
    const [items, total] = await Promise.all([
      StockMovement.find(filter).sort({ at: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize),
      StockMovement.countDocuments(filter),
    ])
    return { items: items.map(toMovement), total }
  },
  // For the nightly reconciliation job: stock must equal the sum of every movement for the product.
  async sumsByProduct(businessId) {
    const rows = await StockMovement.aggregate(tenantPipeline(businessId, [{ $group: { _id: '$productId', totalMilli: { $sum: '$deltaMilli' }, movements: { $sum: 1 } } }]))
    return Object.fromEntries(rows.map((r) => [String(r._id), { totalMilli: r.totalMilli, movements: r.movements }]))
  },
}
