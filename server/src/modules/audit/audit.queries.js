import { escapeRegex } from '../businesses/business.queries.js'

// Pure filter builder for reading the audit trail. `action` ending in "." matches a whole family (e.g. "business.").
export function auditFilter({ businessId, actorUserId, action, outcome, from, to } = {}) {
  const f = {}
  if (businessId) f.businessId = businessId
  if (actorUserId) f.actorUserId = actorUserId
  if (outcome) f.outcome = outcome
  if (action) f.action = action.endsWith('.') ? { $regex: `^${escapeRegex(action)}` } : action
  if (from || to) f.at = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) }
  return f
}

const SECRET_KEY = /pass(word)?|token|secret|hash|otp|authorization|cookie|api[-_]?key/i

// Defence in depth: audit metadata is written as field NAMES only, but anything secret-looking is masked on read too.
export function redactMetadata(value, depth = 0) {
  if (value == null || depth > 4) return value
  if (Array.isArray(value)) return value.map((v) => redactMetadata(v, depth + 1))
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redactMetadata(v, depth + 1)]))
  }
  return value
}
