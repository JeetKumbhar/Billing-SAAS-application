import { assertBusinessId, isObjectId } from '../../lib/tenant.js'
import { trustFilter } from '../../lib/trust.js'
import { ImageCleanup } from './imageCleanup.model.js'
import { ImageUploadIntent } from './imageIntent.model.js'

const sess = (opts) => (opts?.session ? { session: opts.session } : {})
const toIntent = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return { id: String(o._id), businessId: String(o.businessId), productId: String(o.productId), publicId: o.publicId, folder: o.folder, status: o.status, expiresAt: o.expiresAt, createdBy: String(o.createdBy) }
}
const toJob = (d) => {
  const o = d.toObject ? d.toObject() : d
  return { id: String(o._id), businessId: String(o.businessId), publicId: o.publicId, reason: o.reason, status: o.status, attempts: o.attempts }
}

export const imageIntentRepository = {
  async create(businessId, data, opts) {
    const b = assertBusinessId(businessId)
    const [doc] = await ImageUploadIntent.create([{ ...data, businessId: b }], sess(opts))
    return toIntent(doc)
  },
  // Request-time lookups always include businessId and productId.
  async findByPublicId(businessId, productId, publicId) {
    if (!isObjectId(productId)) return null
    return toIntent(await ImageUploadIntent.findOne({ businessId: assertBusinessId(businessId), productId, publicId: String(publicId) }))
  },
  async countPending(businessId, productId, now) {
    return ImageUploadIntent.countDocuments(trustFilter({ businessId: assertBusinessId(businessId), productId, status: 'PENDING', expiresAt: { $gt: new Date(now) } }))
  },
  async setStatus(businessId, id, from, to, opts) {
    const doc = await ImageUploadIntent.findOneAndUpdate({ _id: id, businessId: assertBusinessId(businessId), status: from }, { $set: { status: to } }, { returnDocument: 'after', ...sess(opts) })
    return toIntent(doc)
  },
  // Platform sweep: pending intents past their expiry. Marks them EXPIRED and returns them.
  async expireDue(now, limit = 100) {
    const due = await ImageUploadIntent.find(trustFilter({ status: 'PENDING', expiresAt: { $lte: new Date(now) } })).limit(limit)
    const out = []
    for (const d of due) {
      const r = await ImageUploadIntent.findOneAndUpdate({ _id: d._id, status: 'PENDING' }, { $set: { status: 'EXPIRED' } }, { returnDocument: 'after' })
      if (r) out.push(toIntent(r))
    }
    return out
  },
}

export const imageCleanupRepository = {
  // Idempotent: one row per asset.
  async enqueue(businessId, publicId, reason, now, opts) {
    try {
      await ImageCleanup.updateOne({ publicId }, { $setOnInsert: { businessId: assertBusinessId(businessId), publicId, reason, status: 'PENDING', attempts: 0, nextAttemptAt: new Date(now) } }, { upsert: true, ...sess(opts) })
    } catch (err) {
      if (err?.code !== 11000) throw err
    }
  },
  async due(now, limit = 50) {
    const rows = await ImageCleanup.find(trustFilter({ status: 'PENDING', nextAttemptAt: { $lte: new Date(now) } })).sort({ nextAttemptAt: 1 }).limit(limit)
    return rows.map(toJob)
  },
  async markDone(id) { await ImageCleanup.updateOne({ _id: id }, { $set: { status: 'DONE', lastError: null } }) },
  async markRetry(id, { error, nextAttemptAt, failed }) {
    await ImageCleanup.updateOne({ _id: id }, { $set: { status: failed ? 'FAILED' : 'PENDING', lastError: String(error).slice(0, 200), nextAttemptAt: new Date(nextAttemptAt) }, $inc: { attempts: 1 } })
  },
}
