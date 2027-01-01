import { createTenantRepository } from '../../lib/tenant.js'
import { Category } from './category.model.js'

const toCategory = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return { id: String(o._id), businessId: String(o.businessId), name: o.name, nameKey: o.nameKey, active: o.active, createdAt: o.createdAt, updatedAt: o.updatedAt }
}
const base = createTenantRepository(Category, { toDoc: toCategory })

export const categoryRepository = {
  findById: base.findById,
  count: base.count,
  async findByNameKey(businessId, key) { return base.findOne(businessId, { nameKey: key }) },
  async findManyByIds(businessId, ids) {
    const unique = [...new Set(ids.map(String))]
    if (!unique.length) return []
    return (await base.list(businessId, { filter: { _id: { $in: unique } }, pageSize: unique.length })).items
  },
  async listAll(businessId, { active } = {}) {
    return (await base.list(businessId, { filter: active === undefined ? {} : { active }, sort: { nameKey: 1 }, pageSize: 500 })).items
  },
  create: (businessId, data, opts) => base.create(businessId, { ...data }, opts),
  update: base.update,
  async remove(businessId, id, opts) { return base.remove(businessId, id, opts) },
  allExist: base.allExist,
}
