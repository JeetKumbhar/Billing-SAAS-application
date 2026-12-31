import mongoose from 'mongoose'

export const FEATURES = ['inventory', 'gst', 'productImages', 'reports', 'whatsapp']
export const LIMIT_KEYS = ['maxProducts', 'maxStaff', 'maxBillsPerMonth', 'maxImageStorageMb']

const limits = Object.fromEntries(LIMIT_KEYS.map((k) => [k, { type: Number, min: 0, default: null }])) // null = unlimited
const features = Object.fromEntries(FEATURES.map((k) => [k, { type: Boolean, default: false }]))

// Each edit of a plan's terms creates a NEW version document. Old versions are kept, so subscriptions never change silently.
const schema = new mongoose.Schema(
  {
    code: { type: String, required: true, lowercase: true, trim: true },
    version: { type: Number, required: true, min: 1 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, maxlength: 500, default: null },
    status: { type: String, enum: ['ACTIVE', 'RETIRED'], default: 'ACTIVE' },
    priceMinor: { type: Number, required: true, min: 0 },
    interval: { type: String, enum: ['MONTH', 'YEAR'], required: true },
    limits: { type: new mongoose.Schema(limits, { _id: false }), default: () => ({}) },
    features: { type: new mongoose.Schema(features, { _id: false }), default: () => ({}) },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ code: 1, version: 1 }, { unique: true })
schema.index({ status: 1, code: 1 })

export const Plan = mongoose.models.Plan ?? mongoose.model('Plan', schema)
