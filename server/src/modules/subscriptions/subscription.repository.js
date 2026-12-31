import { Subscription } from './subscription.model.js'
import { subscriptionFilter } from './subscription.queries.js'
import { trustFilter } from '../../lib/trust.js'

const toS = (doc) => {
  if (!doc) return null
  const o = doc.toObject()
  return { ...o, id: String(o._id), businessId: String(o.businessId), _id: undefined }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})

export const subscriptionRepository = {
  async findByBusiness(businessId, opts) {
    return toS(await Subscription.findOne({ businessId }).session(opts?.session ?? null))
  },
  async findByBusinessIds(ids) {
    return (await Subscription.find(trustFilter({ businessId: { $in: ids } }))).map(toS)
  },
  async create(data, opts) {
    const [doc] = await Subscription.create([data], sess(opts))
    return toS(doc)
  },
  // Optimistic update: applies only if `version` is unchanged, so two admins cannot overwrite each other.
  async apply(id, { expectedVersion, set = {}, push = {} }, opts) {
    return toS(await Subscription.findOneAndUpdate({ _id: id, version: expectedVersion }, { $set: set, $push: push, $inc: { version: 1 } }, { returnDocument: 'after', ...sess(opts) }))
  },
  async list({ status, expiringWithinDays, now, page, pageSize }) {
    const filter = trustFilter(subscriptionFilter({ status, expiringWithinDays, now }))
    const [items, total] = await Promise.all([
      Subscription.find(filter).sort({ expiresAt: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize),
      Subscription.countDocuments(filter),
    ])
    return { items: items.map(toS), total }
  },
  async count({ status, expiringWithinDays, now } = {}) {
    return Subscription.countDocuments(trustFilter(subscriptionFilter({ status, expiringWithinDays, now })))
  },
  async findDueForExpiry(now, limit = 500) {
    return (await Subscription.find(trustFilter({ status: { $in: ['TRIAL', 'ACTIVE'] }, expiresAt: { $lt: new Date(now) } })).limit(limit)).map(toS)
  },
}
