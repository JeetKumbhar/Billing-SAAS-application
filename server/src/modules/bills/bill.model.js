import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'

const { ObjectId } = mongoose.Schema.Types
const int = { type: Number, required: true, immutable: true, validate: { validator: Number.isInteger, message: 'must be a whole number' } }
const intOrNull = { type: Number, default: null, immutable: true }
const str = (o = {}) => ({ type: String, default: null, immutable: true, ...o })

// One saved line. Everything is a snapshot: later edits to the product, customer or business never change an issued bill.
const item = new mongoose.Schema(
  {
    lineNo: int,
    productId: { type: ObjectId, required: true },
    nameSnapshot: { type: String, required: true },
    unitSnapshot: { type: String, required: true },
    hsnSnapshot: str(), // GST bills only
    gstRateBpSnapshot: intOrNull, // GST bills only; null = no tax on this line
    qtyMilli: int,
    defaultRatePaise: int, // the product's saved rate when the bill was made
    appliedRatePaise: int, // the rate actually charged
    taxablePaise: int, cgstPaise: int, sgstPaise: int, igstPaise: int, taxPaise: int, lineTotalPaise: int,
    size: str(), challanNo: str(), vehicleNo: str(),
  },
  { _id: false },
)
const taxRow = new mongoose.Schema({ rateBp: int, taxablePaise: int, cgstPaise: int, sgstPaise: int, igstPaise: int, taxPaise: int }, { _id: false })

const schema = new mongoose.Schema(
  {
    number: { type: String, required: true, immutable: true },
    numberSeq: int,
    series: { type: String, required: true, immutable: true },
    date: { type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the business's local calendar day
    invoiceType: { type: String, enum: ['GST', 'NON_GST'], required: true, immutable: true },
    customerId: { type: ObjectId, required: true, immutable: true },
    customerSnapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
    sellerSnapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
    placeOfSupply: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
    supplyType: str({ enum: ['INTRA', 'INTER', null] }),
    transportName: str(), challanNo: str(), vehicleNo: str(), paymentDueDate: str(),
    items: { type: [item], immutable: true },
    itemCount: int,
    taxSummary: { type: [taxRow], immutable: true },
    subtotalPaise: int, taxTotalPaise: int, totalPaise: int,
    roundingRule: { type: String, required: true, immutable: true },
    // Only these change after the bill is saved, and only through the void service and (Phase 26) the payment service.
    status: { type: String, enum: ['FINAL', 'VOID'], default: 'FINAL' },
    paidPaise: { type: Number, default: 0, min: 0 },
    duePaise: { type: Number, required: true, min: 0 },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'UNPAID' },
    voidedAt: { type: Date, default: null }, voidedBy: { type: ObjectId, default: null }, voidReason: { type: String, default: null },
    idempotencyKey: str(), requestHash: str(),
    createdBy: { type: ObjectId, default: null, immutable: true },
    version: { type: Number, default: 0 },
    schemaVersion: { type: Number, default: 1, immutable: true },
  },
  { timestamps: true, minimize: false },
)
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, number: 1 }, { unique: true })
schema.index({ businessId: 1, series: 1, numberSeq: 1 }, { unique: true })
schema.index({ businessId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } })
schema.index({ businessId: 1, date: -1, numberSeq: -1 })
schema.index({ businessId: 1, customerId: 1, date: -1 })
schema.index({ businessId: 1, paymentStatus: 1 })
schema.index({ businessId: 1, 'items.productId': 1, date: -1 })
schema.index({ businessId: 1, createdAt: -1 })

// Bills are never deleted. A mistake is voided (and stays visible).
const refuse = () => { throw new Error('Bills cannot be deleted. Void the bill instead.') }
schema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], { document: false, query: true }, refuse)
schema.pre('deleteOne', { document: true, query: false }, refuse)

export const Bill = mongoose.models.Bill ?? mongoose.model('Bill', schema)
