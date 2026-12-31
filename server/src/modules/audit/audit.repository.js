import { AuditLog } from './audit.model.js'
import { auditFilter } from './audit.queries.js'
import { trustFilter } from '../../lib/trust.js'

const toA = (d) => {
  if (!d) return null
  const o = d.toObject ? d.toObject() : d
  return {
    id: String(o._id), at: o.at, actorUserId: o.actorUserId ? String(o.actorUserId) : null, actorRole: o.actorRole ?? null,
    action: o.action, targetType: o.targetType ?? null, targetId: o.targetId ?? null, businessId: o.businessId ? String(o.businessId) : null,
    outcome: o.outcome, reason: o.reason ?? null, metadata: o.metadata ?? {}, requestId: o.requestId ?? null, ip: o.ip ?? null,
  }
}

// Insert-only by design: this module exposes no update or delete. Reads are paginated and newest first.
export const auditRepository = {
  async record(entry, opts) {
    await AuditLog.create([entry], opts?.session ? { session: opts.session } : {})
  },
  async list({ page, pageSize, ...criteria }) {
    const filter = trustFilter(auditFilter(criteria))
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ at: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      AuditLog.countDocuments(filter),
    ])
    return { items: items.map(toA), total }
  },
}
