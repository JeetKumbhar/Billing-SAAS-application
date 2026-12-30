import mongoose from 'mongoose'

// Phase 17 holds only what login needs. Phase 18 extends this schema (profile, GST, bank, invoice settings).
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: ['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'], default: 'PENDING' },
    statusReason: { type: String, default: null },
    timezone: { type: String, default: 'Asia/Kolkata' },
    currency: { type: String, default: 'INR' },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ slug: 1 }, { unique: true })
schema.index({ status: 1, createdAt: -1 })

export const Business = mongoose.models.Business ?? mongoose.model('Business', schema)
