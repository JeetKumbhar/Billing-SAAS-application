import { createTenantRepository, isObjectId, tenantFilter } from '../../lib/tenant.js'
import { trustFilter } from '../../lib/trust.js'
import { productFilter } from './catalogue.queries.js'
import { Product } from './product.model.js'

const toProduct = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return {
    id: String(o._id), businessId: String(o.businessId), categoryId: String(o.categoryId), name: o.name, nameKey: o.nameKey, unit: o.unit,
    sellingRatePaise: o.sellingRatePaise, description: o.description ?? null, hsn: o.hsn ?? null, gstRateBp: o.gstRateBp ?? null, active: o.active,
    stock: { qtyMilli: o.stock?.qtyMilli ?? 0, lowStockMilli: o.stock?.lowStockMilli ?? 0 },
    image: o.image ? { ...o.image } : null, version: o.version ?? 0, createdAt: o.createdAt, updatedAt: o.updatedAt,
  }
}
const base = createTenantRepository(Product, { toDoc: toProduct })
const sess = (opts) => (opts?.session ? { session: opts.session } : {})

export const productRepository = {
  findById: base.findById,
  count: base.count,
  allExist: base.allExist,
  async list(businessId, { search, categoryId, active, page = 1, pageSize = 20 }) {
    return base.list(businessId, { filter: productFilter({ search, categoryId, active }), sort: { nameKey: 1, _id: 1 }, page, pageSize })
  },
  async findManyByIds(businessId, ids) {
    const unique = [...new Set(ids.map(String))].filter(isObjectId)
    if (!unique.length) return []
    return (await base.list(businessId, { filter: { _id: { $in: unique } }, pageSize: unique.length })).items
  },
  async findByNameKey(businessId, key) { return base.findOne(businessId, { nameKey: key }) },
  create: (businessId, data, opts) => base.create(businessId, data, opts),
  // Conditional update on the version the client last saw. Returns null when the version is stale or the product is missing.
  async updateVersioned(businessId, id, expectedVersion, patch, opts) {
    if (!isObjectId(id)) return null
    const doc = await Product.findOneAndUpdate(
      tenantFilter(businessId, { _id: id, version: expectedVersion }),
      { $set: patch, $inc: { version: 1 } },
      { returnDocument: 'after', runValidators: true, ...sess(opts) },
    )
    return toProduct(doc)
  },
  async remove(businessId, id, opts) { return base.remove(businessId, id, opts) },
  async countByCategory(businessId, categoryId) { return base.count(businessId, { categoryId }) },
  async countsByCategory(businessId) {
    const rows = await base.aggregate(businessId, [{ $group: { _id: '$categoryId', n: { $sum: 1 } } }])
    return Object.fromEntries(rows.map((r) => [String(r._id), r.n]))
  },
  async reassignCategory(businessId, fromId, toId, opts) {
    const r = await Product.updateMany(trustFilter(tenantFilter(businessId, { categoryId: fromId })), { $set: { categoryId: toId }, $inc: { version: 1 } }, sess(opts))
    return r.modifiedCount
  },
  // Compare-and-set on the current image, so two concurrent replace/remove calls cannot both "win".
  async setImage(businessId, id, { expectedPublicId, image }, opts) {
    const cond = expectedPublicId ? { 'image.publicId': expectedPublicId } : { image: { $exists: false } }
    const doc = await Product.findOneAndUpdate(trustFilter(tenantFilter(businessId, { _id: id, ...cond })), { $set: { image }, $inc: { version: 1 } }, { returnDocument: 'after', ...sess(opts) })
    return toProduct(doc)
  },
  async clearImage(businessId, id, { expectedPublicId }, opts) {
    const doc = await Product.findOneAndUpdate(tenantFilter(businessId, { _id: id, 'image.publicId': expectedPublicId }), { $unset: { image: '' }, $inc: { version: 1 } }, { returnDocument: 'after', ...sess(opts) })
    return toProduct(doc)
  },
  async imageBytes(businessId) {
    const [row] = await base.aggregate(businessId, [{ $match: { image: { $exists: true } } }, { $group: { _id: null, bytes: { $sum: '$image.bytes' } } }])
    return row?.bytes ?? 0
  },
  async setStatus(businessId, id, active, opts) {
    const doc = await Product.findOneAndUpdate(tenantFilter(businessId, { _id: id }), { $set: { active }, $inc: { version: 1 } }, { returnDocument: 'after', ...sess(opts) })
    return toProduct(doc)
  },
  // ---- stock (Phase 23). Only the inventory ledger calls these; stock never changes through product edits. ----
  // Atomic relative change. With minBeforeMilli the change only happens if enough stock is there (no overselling), so two
  // concurrent sales can never both take the last unit. Does NOT bump `version`: a sale must not make an open edit form stale.
  // Returns null when the product is missing or the stock condition failed.
  async incStock(businessId, id, deltaMilli, { minBeforeMilli } = {}, opts) {
    if (!isObjectId(id)) return null
    const cond = { _id: id, ...(minBeforeMilli === undefined ? {} : { 'stock.qtyMilli': { $gte: minBeforeMilli } }) }
    const doc = await Product.findOneAndUpdate(trustFilter(tenantFilter(businessId, cond)), { $inc: { 'stock.qtyMilli': deltaMilli } }, { returnDocument: 'before', ...sess(opts) })
    if (!doc) return null
    const beforeMilli = doc.stock?.qtyMilli ?? 0
    return { beforeMilli, afterMilli: beforeMilli + deltaMilli, unit: doc.unit, name: doc.name }
  },
  async setLowStock(businessId, id, lowStockMilli, opts) {
    const doc = await Product.findOneAndUpdate(tenantFilter(businessId, { _id: id }), { $set: { 'stock.lowStockMilli': lowStockMilli } }, { returnDocument: 'after', ...sess(opts) })
    return toProduct(doc)
  },
  // Active products only, capped. The plan's product limit keeps this small.
  async stockRows(businessId, { limit = 5000 } = {}) {
    const docs = await Product.find(tenantFilter(businessId, { active: true })).select('name unit stock').sort({ nameKey: 1, _id: 1 }).limit(limit).lean()
    return docs.map((d) => ({ id: String(d._id), name: d.name, unit: d.unit, qtyMilli: d.stock?.qtyMilli ?? 0, lowStockMilli: d.stock?.lowStockMilli ?? 0 }))
  },
}
