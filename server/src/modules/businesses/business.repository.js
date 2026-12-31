import { Business } from './business.model.js'
import { businessFilter, sortSpec } from './business.queries.js'
import { trustFilter } from '../../lib/trust.js'

const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const toB = (doc) => {
  if (!doc) return null
  const o = doc.toObject()
  return { ...o, id: String(o._id), primaryOwnerMembershipId: o.primaryOwnerMembershipId ? String(o.primaryOwnerMembershipId) : null, _id: undefined }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})

export const businessRepository = {
  async findById(id, opts) {
    if (!isId(id)) return null
    return toB(await Business.findById(id).session(opts?.session ?? null))
  },
  async findManyByIds(ids, opts) {
    return (await Business.find(trustFilter({ _id: { $in: ids } })).session(opts?.session ?? null)).map(toB)
  },
  async create(data, opts) {
    const [doc] = await Business.create([data], sess(opts))
    return toB(doc)
  },
  async update(id, patch, opts) {
    return toB(await Business.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', ...sess(opts) }))
  },
  async list({ search, status, sort, order, page, pageSize }) {
    const filter = trustFilter(businessFilter({ search, status }))
    const [items, total] = await Promise.all([
      Business.find(filter).sort(sortSpec(sort, order)).skip((page - 1) * pageSize).limit(pageSize),
      Business.countDocuments(filter),
    ])
    return { items: items.map(toB), total }
  },
  async countByStatus() {
    const rows = await Business.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }])
    return Object.fromEntries(rows.map((r) => [r._id, r.n]))
  },
  // Moves status only if it is still `from` (guards against two admins acting at once). Returns null if it was not.
  async transitionStatus(id, { from, to, reason, by, now }, opts) {
    const entry = { from, to, at: new Date(now), by, reason: reason ?? null }
    return toB(
      await Business.findOneAndUpdate(
        { _id: id, status: from },
        { $set: { status: to, statusReason: reason ?? null, ...(to === 'ARCHIVED' ? { archivedAt: new Date(now) } : {}) }, $push: { statusHistory: entry } },
        { returnDocument: 'after', ...sess(opts) },
      ),
    )
  },
  // Sets the primary owner pointer only if it still equals `expected` (null for a business without an owner).
  async setPrimaryOwner(id, { expected, membershipId }, opts) {
    return toB(await Business.findOneAndUpdate({ _id: id, primaryOwnerMembershipId: expected ?? null }, { $set: { primaryOwnerMembershipId: membershipId } }, { returnDocument: 'after', ...sess(opts) }))
  },
}
