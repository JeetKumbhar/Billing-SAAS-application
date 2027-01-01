import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    nameKey: { type: String, required: true },
    mobile: { type: String, required: true, match: /^[6-9]\d{9}$/ }, // bare 10 digits
    address: { type: String, default: null, maxlength: 300 },
    billingAddress: { type: String, default: null, maxlength: 300 },
    gstin: { type: String, default: null }, // format-checked only, never verified with GSTN
    stateCode: { type: String, default: null }, // the customer's state: the default place of supply
    notes: { type: String, default: null, maxlength: 500 },
    active: { type: Boolean, default: true },
    version: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true, minimize: false },
)
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, mobile: 1 }, { unique: true }) // one customer per mobile number within a business
schema.index({ businessId: 1, nameKey: 1 })
schema.index({ businessId: 1, active: 1, nameKey: 1 })

export const Customer = mongoose.models.Customer ?? mongoose.model('Customer', schema)
