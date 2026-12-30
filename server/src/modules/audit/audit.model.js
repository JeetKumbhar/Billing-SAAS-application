import mongoose from 'mongoose'

const schema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorRole: { type: String, default: null },
    action: { type: String, required: true },
    targetType: { type: String, default: null },
    targetId: { type: String, default: null },
    businessId: { type: mongoose.Schema.Types.ObjectId, default: null },
    outcome: { type: String, enum: ['SUCCESS', 'DENIED', 'FAILED'], required: true },
    reason: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    requestId: { type: String, default: null },
    ip: { type: String, default: null },
  },
  { versionKey: false },
)

schema.index({ at: -1 })
schema.index({ businessId: 1, at: -1 })
schema.index({ actorUserId: 1, at: -1 })
schema.index({ action: 1, at: -1 })

export const AuditLog = mongoose.models.AuditLog ?? mongoose.model('AuditLog', schema)
