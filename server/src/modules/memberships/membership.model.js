import mongoose from 'mongoose'
import { DEFAULT_STAFF_PERMISSIONS, PERMISSIONS } from '../../lib/permissions.js'

const permissions = Object.fromEntries(PERMISSIONS.map((key) => [key, { type: Boolean, default: DEFAULT_STAFF_PERMISSIONS[key] }]))

const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    role: { type: String, enum: ['OWNER', 'STAFF'], required: true },
    isPrimaryOwner: { type: Boolean, default: false },
    permissions: { type: new mongoose.Schema(permissions, { _id: false }), default: () => ({}) },
    status: { type: String, enum: ['INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED'], default: 'ACTIVE' },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    joinedAt: { type: Date, default: null },
    removedAt: { type: Date, default: null },
    history: [{ _id: false, action: String, at: Date, by: mongoose.Schema.Types.ObjectId, reason: String }],
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ userId: 1, businessId: 1 }, { unique: true })
schema.index({ businessId: 1, status: 1, role: 1 })
// At most one active primary owner per business.
schema.index({ businessId: 1 }, { unique: true, partialFilterExpression: { isPrimaryOwner: true, status: 'ACTIVE' } })

export const Membership = mongoose.models.Membership ?? mongoose.model('Membership', schema)
