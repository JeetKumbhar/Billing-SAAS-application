import mongoose from 'mongoose'

const address = new mongoose.Schema(
  { line1: String, line2: String, city: String, district: String, state: String, stateCode: String, pincode: String },
  { _id: false },
)

const history = new mongoose.Schema(
  { from: String, to: String, at: Date, by: mongoose.Schema.Types.ObjectId, reason: String },
  { _id: false },
)

// Phase 18 adds the profile and administrative fields. Phase 28 adds GST, bank, invoice and inventory settings.
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    legalName: { type: String, trim: true, maxlength: 160, default: null },
    status: { type: String, enum: ['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'], default: 'PENDING' },
    statusReason: { type: String, default: null },
    statusHistory: [history],
    contact: { mobile: { type: String, default: null }, email: { type: String, lowercase: true, trim: true, default: null } },
    address: { type: address, default: () => ({}) },
    timezone: { type: String, default: 'Asia/Kolkata' },
    currency: { type: String, default: 'INR' },
    // Phase 23. Stock tracking is OFF until the owner turns it on, and only works when the plan includes `inventory`.
    inventory: {
      enabled: { type: Boolean, default: false },
      allowNegativeStock: { type: Boolean, default: false },
      lowStockDefaultMilli: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    },
    // Phase 25 reads these to build invoices. Phase 28 adds the owner screens and APIs that edit them.
    // Only the MASKED bank account is kept here; the full number, if ever stored, is a Phase 28 decision (encryption).
    proprietor: { type: String, trim: true, maxlength: 100, default: null },
    invocation: { type: String, trim: true, maxlength: 100, default: null },
    tagline: { type: String, trim: true, maxlength: 100, default: null },
    pan: { type: String, trim: true, maxlength: 10, default: null },
    bank: { bankName: { type: String, default: null }, accountMasked: { type: String, default: null }, ifsc: { type: String, default: null } },
    invoice: {
      prefix: { type: String, default: 'INV', match: /^[A-Z0-9]{1,8}$/ },
      paymentTerms: { type: String, maxlength: 300, default: null },
      lateInterestClause: { type: String, maxlength: 300, default: null },
      notes: { type: String, maxlength: 300, default: null },
    },
    gst: {
      enabled: { type: Boolean, default: false },
      gstin: { type: String, default: null }, // format-checked only, never verified with GSTN
      legalName: { type: String, default: null },
      address: { type: String, default: null },
      stateCode: { type: String, default: null },
    },
    adminNotes: { type: String, maxlength: 1000, default: null },
    primaryOwnerMembershipId: { type: mongoose.Schema.Types.ObjectId, default: null },
    archivedAt: { type: Date, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ slug: 1 }, { unique: true })
schema.index({ status: 1, createdAt: -1 })
schema.index({ name: 1 })

export const Business = mongoose.models.Business ?? mongoose.model('Business', schema)
