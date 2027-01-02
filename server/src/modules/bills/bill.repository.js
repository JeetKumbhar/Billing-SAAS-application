import mongoose from 'mongoose'
import { isObjectId, tenantFilter, tenantPipeline } from '../../lib/tenant.js'
import { trustFilter } from '../../lib/trust.js'
import { billFilter, sortSpec } from './bill.queries.js'
import { Bill } from './bill.model.js'

const toBill = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  const plain = (v) => (v && typeof v === 'object' && !(v instanceof Date) ? JSON.parse(JSON.stringify(v)) : v)
  return {
    ...o, id: String(o._id), _id: undefined, __v: undefined, businessId: String(o.businessId), customerId: String(o.customerId),
    customerSnapshot: plain(o.customerSnapshot), sellerSnapshot: plain(o.sellerSnapshot), placeOfSupply: plain(o.placeOfSupply),
    items: o.items ? o.items.map((i) => ({ ...i, productId: String(i.productId) })) : undefined,
    voidedBy: o.voidedBy ? String(o.voidedBy) : null, createdBy: o.createdBy ? String(o.createdBy) : null,
  }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})
const inSession = (q, opts) => (opts?.session ? q.session(opts.session) : q)

export const billRepository = {
  async create(businessId, data, opts) {
    const [doc] = await Bill.create([{ ...data, businessId }], sess(opts))
    return toBill(doc)
  },
  async findById(businessId, id, opts) {
    if (!isObjectId(id)) return null
    return toBill(await inSession(Bill.findOne(tenantFilter(businessId, { _id: id })), opts))
  },
  async findByIdempotencyKey(businessId, key, opts) {
    return toBill(await inSession(Bill.findOne(tenantFilter(businessId, { idempotencyKey: key })), opts))
  },
  // List rows leave out the line items (they can be long); the detail call returns everything.
  async list(businessId, { sort, page = 1, pageSize = 20, ...query }) {
    const filter = trustFilter(tenantFilter(businessId, billFilter(query)))
    const [items, total] = await Promise.all([
      Bill.find(filter).select('-items -taxSummary -sellerSnapshot').sort(sortSpec(sort)).skip((page - 1) * pageSize).limit(pageSize),
      Bill.countDocuments(filter),
    ])
    return { items: items.map(toBill), total }
  },
  // Bills created since an instant (for the monthly plan limit). Void bills still count: voiding does not give the quota back.
  async countSince(businessId, since) {
    return Bill.countDocuments(trustFilter(tenantFilter(businessId, { createdAt: { $gte: since } })))
  },
  async existsWithProduct(businessId, productId) {
    if (!isObjectId(productId)) return false
    return (await Bill.exists(tenantFilter(businessId, { 'items.productId': productId }))) !== null
  },
  // FINAL and unpaid only, checked in the same atomic update, so a payment and a void can never both win.
  async markVoid(businessId, id, { by, reason, at }, opts) {
    if (!isObjectId(id)) return null
    const doc = await Bill.findOneAndUpdate(
      tenantFilter(businessId, { _id: id, status: 'FINAL', paidPaise: 0 }),
      { $set: { status: 'VOID', voidedAt: at, voidedBy: by, voidReason: reason }, $inc: { version: 1 } },
      { returnDocument: 'after', ...sess(opts) },
    )
    return toBill(doc)
  },
  // Frequently Sold: per product, in how many DISTINCT final bills it appears since `since` (epoch ms).
  async productBillCounts(businessId, { since }) {
    const rows = await Bill.aggregate(tenantPipeline(businessId, [
      { $match: { status: 'FINAL', createdAt: { $gte: new Date(since) } } },
      { $unwind: '$items' },
      { $group: { _id: { bill: '$_id', product: '$items.productId' }, name: { $first: '$items.nameSnapshot' } } },
      { $group: { _id: '$_id.product', billCount: { $sum: 1 }, name: { $first: '$name' } } },
    ]))
    return rows.map((r) => ({ productId: String(r._id), billCount: r.billCount, nameKey: String(r.name ?? '').toLowerCase() }))
  },
  async customerTotals(businessId, customerId) {
    if (!isObjectId(customerId)) return { billCount: 0, totalBilledPaise: 0, paidPaise: 0 }
    const [row] = await Bill.aggregate(tenantPipeline(businessId, [
      { $match: { customerId: new mongoose.Types.ObjectId(customerId), status: 'FINAL' } },
      { $group: { _id: null, billCount: { $sum: 1 }, totalBilledPaise: { $sum: '$totalPaise' }, paidPaise: { $sum: '$paidPaise' } } },
    ]))
    return row ? { billCount: row.billCount, totalBilledPaise: row.totalBilledPaise, paidPaise: row.paidPaise } : { billCount: 0, totalBilledPaise: 0, paidPaise: 0 }
  },
}
