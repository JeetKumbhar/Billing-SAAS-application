import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameKey: { type: String, required: true },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, nameKey: 1 }, { unique: true })
schema.index({ businessId: 1, active: 1 })

export const Category = mongoose.models.Category ?? mongoose.model('Category', schema)
