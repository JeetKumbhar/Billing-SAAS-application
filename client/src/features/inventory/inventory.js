// Inventory rules for the demo. Stock changes only through recorded movements, which are only ever appended.
// Each change returns { data } or { errors } and never mutates its input.
export const MOVEMENT_TYPES = ['Opening balance', 'Stock in', 'Adjustment', 'Sale']
export const WHOLE_UNITS = ['Bag', 'Pc']
export const STOCK_STATUSES = ['In stock', 'Low stock', 'Out of stock']
export const STATUS_TONE = { 'In stock': 'green', 'Low stock': 'amber', 'Out of stock': 'red' }
export const STOCK_ACTIONS = {
  'stock-in': { label: 'Stock in (goods received)', type: 'Stock in', sign: 1 },
  increase: { label: 'Adjustment: add stock', type: 'Adjustment', sign: 1 },
  decrease: { label: 'Adjustment: remove stock', type: 'Adjustment', sign: -1 },
}

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
export const round3 = (n) => Math.round(n * 1000) / 1000
export const stockOf = (product) => product.stockQty ?? 0
export const formatQty = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n)

export function stockStatus(product) {
  const qty = stockOf(product)
  if (qty <= 0) return 'Out of stock'
  return qty <= (product.lowStockThreshold ?? 0) ? 'Low stock' : 'In stock'
}

// Quantities have up to 3 decimals; Bag and Pc must be whole numbers.
export function quantityError(text, unit, { allowZero = false } = {}) {
  const value = clean(text)
  if (!/^\d+(\.\d{1,3})?$/.test(value)) return 'Enter a quantity with up to 3 decimals.'
  const number = Number(value)
  if (!allowZero && number <= 0) return 'Enter a quantity above 0.'
  if (WHOLE_UNITS.includes(unit) && !Number.isInteger(number)) return `${unit} must be a whole number.`
  return null
}

export const actorName = (data) => data.users?.[0]?.name ?? 'Owner'

const nextMovementId = (movements) =>
  `mov-${String(movements.reduce((max, m) => Math.max(max, Number(m.id.replace('mov-', '')) || 0), 0) + 1).padStart(4, '0')}`

// Appends one movement and sets the product's on-hand quantity to its "after" value, together.
export function appendMovement(data, product, { type, qtyDelta, reference = '', billId = '', reason }, now = new Date()) {
  const movements = data.stockMovements ?? []
  const before = stockOf(product)
  const after = round3(before + qtyDelta)
  const movement = {
    id: nextMovementId(movements), productId: product.id, productName: product.name, type, qtyDelta: round3(qtyDelta),
    before, after, unit: product.unit, reference, billId, reason, actor: actorName(data), at: now.toISOString(),
  }
  return {
    ...data,
    products: data.products.map((p) => (p.id === product.id ? { ...p, stockQty: after } : p)),
    stockMovements: [...movements, movement],
  }
}

// kind is 'stock-in', 'increase' or 'decrease'. A quantity and a reason are always required.
export function recordStockChange(data, { productId, kind, qty, reason }, now = new Date()) {
  const product = data.products.find((p) => p.id === productId)
  const action = STOCK_ACTIONS[kind]
  const errors = {}
  if (!product) errors.productId = 'Product not found.'
  if (!action) errors.kind = 'Choose what to record.'
  if (!clean(reason)) errors.reason = 'Enter a reason.'
  if (product) {
    const problem = quantityError(qty, product.unit)
    if (problem) errors.qty = problem
    else if (action?.sign < 0 && Number(qty) > stockOf(product)) errors.qty = `Only ${formatQty(stockOf(product))} ${product.unit} in stock, so that much cannot be removed.`
  }
  if (Object.keys(errors).length) return { errors }
  const delta = action.sign * Number(clean(qty))
  return { data: appendMovement(data, product, { type: action.type, qtyDelta: delta, reason: clean(reason) }, now) }
}

// Items that ask for more than is on hand. Returns { [productId]: message }, empty when everything is available.
export function stockShortages(data, items) {
  const wanted = new Map()
  for (const item of items) wanted.set(item.productId, round3((wanted.get(item.productId) ?? 0) + item.qty))
  const problems = {}
  for (const [productId, qty] of wanted) {
    const product = data.products.find((p) => p.id === productId)
    if (product && qty > stockOf(product)) problems[productId] = `Only ${formatQty(stockOf(product))} ${product.unit} in stock.`
  }
  return problems
}

// Deducts a saved bill's items from stock, once, as part of the same data change that saved the bill.
export function applySale(data, bill, now = new Date()) {
  return bill.items.reduce((next, item) => {
    const product = next.products.find((p) => p.id === item.productId)
    return appendMovement(next, product, { type: 'Sale', qtyDelta: -item.qty, reference: bill.number, billId: bill.id, reason: `Sale on bill ${bill.number}` }, now)
  }, data)
}

export function filterMovements(movements, { productId = '', type = '' }) {
  return movements
    .filter((m) => !productId || m.productId === productId)
    .filter((m) => !type || m.type === type)
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
}

export const stockSummary = (products) => ({
  low: products.filter((p) => stockStatus(p) === 'Low stock').length,
  out: products.filter((p) => stockStatus(p) === 'Out of stock').length,
})
