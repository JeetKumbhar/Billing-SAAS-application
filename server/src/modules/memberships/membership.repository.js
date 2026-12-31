import { flattenPermissions } from '../../lib/permissions.js'
import { Membership } from './membership.model.js'
import { trustFilter } from '../../lib/trust.js'

const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const toM = (doc) => {
  if (!doc) return null
  const o = doc.toObject()
  return { ...o, permissions: flattenPermissions(o.permissions), id: String(o._id), userId: String(o.userId), businessId: String(o.businessId), _id: undefined }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})
const q = (query, opts) => query.session(opts?.session ?? null)

export const membershipRepository = {
  async findActiveByUser(userId, opts) {
    return (await q(Membership.find({ userId, status: 'ACTIVE' }).sort({ createdAt: 1 }), opts)).map(toM)
  },
  async findById(id, opts) {
    if (!isId(id)) return null
    return toM(await q(Membership.findById(id), opts))
  },
  async findByUserAndBusiness(userId, businessId, opts) {
    return toM(await q(Membership.findOne({ userId, businessId }), opts))
  },
  async findPrimaryOwner(businessId, opts) {
    return toM(await q(Membership.findOne({ businessId, isPrimaryOwner: true, status: 'ACTIVE' }), opts))
  },
  async findManyByIds(ids, opts) {
    return (await q(Membership.find(trustFilter({ _id: { $in: ids } })), opts)).map(toM)
  },
  // OWNER memberships (any status except REMOVED) for the given users, for the Admin owner views.
  async findOwnerMembershipsByUsers(userIds, opts) {
    return (await q(Membership.find(trustFilter({ userId: { $in: userIds }, role: 'OWNER', status: { $ne: 'REMOVED' } })), opts)).map(toM)
  },
  async ownerUserIds(opts) {
    return (await q(Membership.distinct('userId', trustFilter({ role: 'OWNER', status: { $ne: 'REMOVED' } })), opts)).map(String)
  },
  async countActiveStaff(businessId, opts) {
    return q(Membership.countDocuments({ businessId, role: 'STAFF', status: 'ACTIVE' }), opts)
  },
  async create(data, opts) {
    const [doc] = await Membership.create([data], sess(opts))
    return toM(doc)
  },
  // Ends primary ownership only if the membership is still the active primary owner. Returns null otherwise.
  async demotePrimaryOwner(id, { to, by, reason, now }, opts) {
    const set = to === 'REMOVED' ? { isPrimaryOwner: false, role: 'STAFF', status: 'REMOVED', removedAt: new Date(now) } : { isPrimaryOwner: false, role: 'STAFF' }
    return toM(
      await Membership.findOneAndUpdate(
        { _id: id, isPrimaryOwner: true, status: 'ACTIVE' },
        { $set: set, $push: { history: { action: `ownership.ended:${to}`, at: new Date(now), by, reason } } },
        { returnDocument: 'after', ...sess(opts) },
      ),
    )
  },
  async promoteToPrimaryOwner(id, { by, reason, now }, opts) {
    return toM(
      await Membership.findOneAndUpdate(
        { _id: id },
        { $set: { role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', removedAt: null, joinedAt: new Date(now) }, $push: { history: { action: 'ownership.granted', at: new Date(now), by, reason } } },
        { returnDocument: 'after', ...sess(opts) },
      ),
    )
  },
}
