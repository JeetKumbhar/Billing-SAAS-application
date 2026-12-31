import mongoose from 'mongoose'

const snapshot = new mongoose.Schema(
  { planId: mongoose.Schema.Types.ObjectId, code: String, version: Number, name: String, priceMinor: Number, interval: String, limits: mongoose.Schema.Types.Mixed, features: mongoose.Schema.Types.Mixed },
  { _id: false },
)
const history = new mongoose.Schema(
  { event: String, at: Date, by: mongoose.Schema.Types.ObjectId, reason: String, details: mongoose.Schema.Types.Mixed },
  { _id: false },
)
const note = new mongoose.Schema({ at: Date, by: mongoose.Schema.Types.ObjectId, note: String, amountPaise: Number, reference: String }, { _id: false })

// One subscription record per business for its whole life; changes are recorded in `history`.
const schema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['TRIAL', 'ACTIVE', 'EXPIRED', 'SUSPENDED'], required: true },
    planSnapshot: { type: snapshot, required: true },
    pendingChange: { type: new mongoose.Schema({ planSnapshot: snapshot, requestedAt: Date, by: mongoose.Schema.Types.ObjectId }, { _id: false }), default: null },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    graceUntil: { type: Date, required: true },
    history: [history],
    manualPaymentNotes: [note],
    version: { type: Number, default: 0 },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ businessId: 1 }, { unique: true })
schema.index({ status: 1, expiresAt: 1 })
schema.index({ 'planSnapshot.planId': 1 })

export const Subscription = mongoose.models.Subscription ?? mongoose.model('Subscription', schema)
