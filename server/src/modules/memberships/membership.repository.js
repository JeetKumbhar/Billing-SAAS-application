import { flattenPermissions } from '../../lib/permissions.js'
import { Membership } from './membership.model.js'

const toM = (doc) => {
  if (!doc) return null
  const o = doc.toObject()
  return { ...o, permissions: flattenPermissions(o.permissions), id: String(o._id), userId: String(o.userId), businessId: String(o.businessId), _id: undefined }
}

export const membershipRepository = {
  async findActiveByUser(userId) {
    return (await Membership.find({ userId, status: 'ACTIVE' }).sort({ createdAt: 1 })).map(toM)
  },
  async findById(id) {
    if (!/^[a-f\d]{24}$/i.test(String(id))) return null
    return toM(await Membership.findById(id))
  },
}
