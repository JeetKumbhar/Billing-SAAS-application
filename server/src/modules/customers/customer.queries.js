import { normalizeMobile } from '../../lib/phone.js'
import { escapeRegex } from '../businesses/business.queries.js'
import { nameKey } from '../catalogue/catalogue.queries.js'

const looksNumeric = (s) => /^\+?[\d\s-]+$/.test(s)

// Pure filter builder (tested with mingo). businessId is added by the tenant repository, never here.
// A search of only digits (3 or more) matches mobile numbers; anything else matches names. Regex characters are escaped.
export function customerFilter({ search, active, stateCode, hasGstin } = {}) {
  const f = {}
  if (active !== undefined) f.active = active
  if (stateCode) f.stateCode = stateCode
  if (hasGstin !== undefined) f.gstin = hasGstin ? { $ne: null } : null
  const text = String(search ?? '').trim()
  if (text) {
    if (looksNumeric(text)) {
      const digits = text.replace(/\D/g, '')
      const full = normalizeMobile(text)
      if (full) f.mobile = full // a complete number, in any format ("+91 98765 43210"), matches exactly
      else if (digits.length >= 3) f.mobile = { $regex: escapeRegex(digits) }
      else f.nameKey = { $regex: escapeRegex(nameKey(text)) }
    } else {
      f.nameKey = { $regex: escapeRegex(nameKey(text)) }
    }
  }
  return f
}

// How a lookup text is understood. Deliberately simple so the result is predictable:
//   a complete mobile number      -> exact mobile
//   3+ digits of a mobile number  -> partial mobile (suggestions only)
//   anything else with 2+ letters -> name (exact full-name match first, then partial suggestions)
export function parseLookup(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return { kind: 'empty' }
  if (looksNumeric(text)) {
    const mobile = normalizeMobile(text)
    if (mobile) return { kind: 'mobile', mobile }
    const digits = text.replace(/\D/g, '')
    return digits.length >= 3 ? { kind: 'partialMobile', digits } : { kind: 'tooShort' }
  }
  const key = nameKey(text)
  return key.length >= 2 ? { kind: 'name', key } : { kind: 'tooShort' }
}

export const sortSpec = (sort) => (sort === 'recent' ? { createdAt: -1, _id: -1 } : { nameKey: 1, _id: 1 })
