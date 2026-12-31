import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'

// One atomic counter per business and key (e.g. "invoice:2026-27"). Numbers are never shared between businesses.
const schema = new mongoose.Schema({ key: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } }, { versionKey: false })
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, key: 1 }, { unique: true })

export const Counter = mongoose.models.Counter ?? mongoose.model('Counter', schema)
