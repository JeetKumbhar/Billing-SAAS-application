import { escapeRegex } from '../businesses/business.queries.js'

// "  Ultra-Tech   Cement " -> display "Ultra-Tech Cement", key "ultra-tech cement". Used for case-insensitive uniqueness.
export const cleanName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ')
export const nameKey = (s) => cleanName(s).toLowerCase()

// Pure filter builder (tested with mingo). businessId is added by the tenant repository, never here.
export function productFilter({ search, categoryId, active } = {}) {
  const f = {}
  if (categoryId) f.categoryId = categoryId
  if (active !== undefined) f.active = active
  const key = search ? nameKey(search) : ''
  if (key) f.nameKey = { $regex: escapeRegex(key) }
  return f
}

// Frequently Sold ranking. Input rows are per-product counts of DISTINCT eligible bills in the window
// (cancelled/void bills must already be excluded by the bills module). Ranked by distinct bills, then by name for a
// stable order. Raw quantities are never compared because units differ.
export function rankFrequentlySold(rows, { limit = 8, minBills = 2 } = {}) {
  return rows
    .filter((r) => r.billCount >= minBills)
    .sort((a, b) => b.billCount - a.billCount || String(a.nameKey).localeCompare(String(b.nameKey)) || String(a.productId).localeCompare(String(b.productId)))
    .slice(0, limit)
}
