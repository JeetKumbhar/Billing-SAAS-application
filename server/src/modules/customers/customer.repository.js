import { createTenantRepository, isObjectId, tenantFilter } from '../../lib/tenant.js'
import { customerFilter, sortSpec } from './customer.queries.js'
import { Customer } from './customer.model.js'

const toCustomer = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return {
    id: String(o._id), businessId: String(o.businessId), name: o.name, nameKey: o.nameKey, mobile: o.mobile, address: o.address ?? null,
    billingAddress: o.billingAddress ?? null, gstin: o.gstin ?? null, stateCode: o.stateCode ?? null, notes: o.notes ?? null, active: o.active,
    version: o.version ?? 0, createdAt: o.createdAt, updatedAt: o.updatedAt,
  }
}
const base = createTenantRepository(Customer, { toDoc: toCustomer })
const sess = (opts) => (opts?.session ? { session: opts.session } : {})

export const customerRepository = {
  findById: base.findById,
  count: base.count,
  async list(businessId, { search, active, stateCode, hasGstin, sort, page = 1, pageSize = 20 }) {
    return base.list(businessId, { filter: customerFilter({ search, active, stateCode, hasGstin }), sort: sortSpec(sort), page, pageSize })
  },
  async findByMobile(businessId, mobile, opts) { return base.findOne(businessId, { mobile }, opts) },
  // Lookup candidates. Exact full-name matches, or partial name / partial mobile suggestions. Always active customers only.
  async findByNameKey(businessId, key, { limit = 11 } = {}) {
    return (await base.list(businessId, { filter: { active: true, nameKey: key }, sort: sortSpec('name'), pageSize: limit })).items
  },
  async suggest(businessId, { search, limit = 10 }) {
    return (await base.list(businessId, { filter: customerFilter({ search, active: true }), sort: sortSpec('name'), pageSize: limit })).items
  },
  create: (businessId, data, opts) => base.create(businessId, data, opts),
  async updateVersioned(businessId, id, expectedVersion, patch, opts) {
    if (!isObjectId(id)) return null
    const doc = await Customer.findOneAndUpdate(tenantFilter(businessId, { _id: id, version: expectedVersion }), { $set: patch, $inc: { version: 1 } }, { returnDocument: 'after', runValidators: true, ...sess(opts) })
    return toCustomer(doc)
  },
  async setStatus(businessId, id, active, opts) {
    const doc = await Customer.findOneAndUpdate(tenantFilter(businessId, { _id: id }), { $set: { active }, $inc: { version: 1 } }, { returnDocument: 'after', ...sess(opts) })
    return toCustomer(doc)
  },
}
