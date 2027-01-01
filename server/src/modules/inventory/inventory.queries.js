import { createHash } from 'node:crypto'

export const MOVEMENT_TYPES = ['OPENING', 'STOCK_IN', 'ADJUST', 'SALE', 'VOID_RETURN']

// Stable JSON (sorted keys) so the same request always hashes the same, whatever order the client sent fields in.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value ?? null)
}
export const hashRequest = (value) => createHash('sha256').update(canonical(value)).digest('hex')

// Mongo filter for the movement list. Dates are already Date objects (validated upstream).
export function movementFilter({ productId, type, from, to } = {}) {
  const filter = {}
  if (productId) filter.productId = productId
  if (type) filter.type = type
  if (from || to) filter.at = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) }
  return filter
}

// OUT = nothing left (or below zero). LOW = at or under the alert level. The product's own level wins; 0 means "use the business default".
export function classifyStock(row, businessDefaultMilli = 0) {
  const thresholdMilli = row.lowStockMilli > 0 ? row.lowStockMilli : businessDefaultMilli
  if (row.qtyMilli <= 0) return { status: 'OUT', thresholdMilli }
  if (thresholdMilli > 0 && row.qtyMilli <= thresholdMilli) return { status: 'LOW', thresholdMilli }
  return { status: 'OK', thresholdMilli }
}

export function summarizeStock(rows, businessDefaultMilli = 0, { listLimit = 50 } = {}) {
  const out = []
  const low = []
  let negative = 0
  for (const row of rows) {
    const { status, thresholdMilli } = classifyStock(row, businessDefaultMilli)
    if (row.qtyMilli < 0) negative += 1
    const item = { productId: row.id, name: row.name, unit: row.unit, qtyMilli: row.qtyMilli, thresholdMilli }
    if (status === 'OUT') out.push(item)
    else if (status === 'LOW') low.push(item)
  }
  const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  out.sort(byName); low.sort(byName)
  return {
    totals: { tracked: rows.length, outOfStock: out.length, lowStock: low.length, negative },
    outOfStock: out.slice(0, listLimit),
    lowStock: low.slice(0, listLimit),
    truncated: out.length > listLimit || low.length > listLimit,
  }
}
