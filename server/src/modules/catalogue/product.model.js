import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'

const imageSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    secureUrl: { type: String, required: true },
    resourceType: { type: String, default: 'image' },
    format: String,
    bytes: Number,
    width: Number,
    height: Number,
    version: Number,
    alt: { type: String, default: null, maxlength: 120 },
    uploadedAt: Date,
  },
  { _id: false },
)

const schema = new mongoose.Schema(
  {
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameKey: { type: String, required: true },
    unit: { type: String, required: true, trim: true, maxlength: 20 },
    sellingRatePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    description: { type: String, default: null, maxlength: 500 },
    hsn: { type: String, default: null },
    // null means "not configured". It is NEVER defaulted to a rate such as 18%.
    gstRateBp: { type: Number, default: null, min: 0, max: 10000, validate: { validator: (v) => v === null || Number.isInteger(v) } },
    active: { type: Boolean, default: true },
    stock: { qtyMilli: { type: Number, default: 0 }, lowStockMilli: { type: Number, default: 0 } },
    image: { type: imageSchema, default: undefined },
    images: { type: [imageSchema], default: undefined }, // reserved for a future gallery
    version: { type: Number, default: 0 }, // optimistic lock: 409 STALE_VERSION on a lost update
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true, minimize: false },
)
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, nameKey: 1 }, { unique: true })
schema.index({ businessId: 1, categoryId: 1, active: 1 })
schema.index({ businessId: 1, active: 1, nameKey: 1 })

export const Product = mongoose.models.Product ?? mongoose.model('Product', schema)
