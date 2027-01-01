import mongoose from 'mongoose'
import { tenantPlugin } from '../../lib/tenant.js'
import { MOVEMENT_TYPES } from './inventory.queries.js'

// Append-only ledger. A mistake is corrected with a NEW compensating row, never by editing or deleting an old one.
// Mongoose blocks every update/delete path below. The database-level guarantee (a DB user with insert/find only
// on this collection) is a Phase 36 deployment task; application code cannot change history either way.
const schema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true, immutable: true },
    deltaMilli: { type: Number, required: true, immutable: true, validate: { validator: (v) => Number.isInteger(v) && v !== 0, message: 'deltaMilli must be a non-zero integer.' } },
    beforeMilli: { type: Number, required: true, immutable: true, validate: Number.isInteger },
    afterMilli: { type: Number, required: true, immutable: true, validate: Number.isInteger },
    unit: { type: String, default: null, immutable: true }, // the unit at the time of the movement
    refType: { type: String, enum: ['BILL', 'MANUAL'], required: true, immutable: true },
    refId: { type: String, default: null, immutable: true }, // bill id for SALE / VOID_RETURN
    opKey: { type: String, required: true, immutable: true, maxlength: 200 },
    requestHash: { type: String, default: null, immutable: true },
    reason: { type: String, default: null, immutable: true, maxlength: 200 },
    note: { type: String, default: null, immutable: true, maxlength: 300 },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true },
    at: { type: Date, required: true, immutable: true },
  },
  { timestamps: false, minimize: false },
)
schema.plugin(tenantPlugin)
schema.index({ businessId: 1, opKey: 1 }, { unique: true })
schema.index({ businessId: 1, productId: 1, at: -1, _id: -1 })
schema.index({ businessId: 1, at: -1, _id: -1 })
schema.index({ businessId: 1, refType: 1, refId: 1 })

const BLOCKED = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']
const refuse = () => { throw new Error('Stock movements are append-only. Record a compensating movement instead.') }
schema.pre(BLOCKED, { document: false, query: true }, refuse)
schema.pre('deleteOne', { document: true, query: false }, refuse)
schema.pre('bulkWrite', refuse)
schema.pre('save', function appendOnlySave() { if (!this.isNew) refuse() })

export const StockMovement = mongoose.models.StockMovement ?? mongoose.model('StockMovement', schema)
