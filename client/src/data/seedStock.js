// Demo stock for every product: opening balances, some stock-in and adjustments, and a sale movement for
// each seeded bill item. Opening quantities are worked out so the history ends exactly at the target stock.
import { daysBefore } from '../lib/dates.js'

// [on hand now, low-stock threshold], in the same order as the seeded products.
const TARGETS = [
  [85, 20], [60, 20], [14, 20], [40, 20],
  [1800, 200], [1200, 200], [150, 200], [0, 20],
  [38, 5], [22, 5], [4, 5], [30, 5], [25, 5], [28, 5], [18, 5],
  [12000, 1000], [6000, 1000], [40, 50], [900, 100],
  [55, 20], [12, 20], [300, 50], [70, 20], [18, 20],
]
// Product number: [quantity, reason]
const STOCK_IN = { 1: [50, 'Purchase received from supplier'], 9: [10, 'Truck load received'], 16: [2000, 'Purchase received from supplier'] }
const INCREASE = { 9: [1.5, 'Stock count correction'] }
const DECREASE = { 5: [15, 'Damaged in storage'], 20: [2, 'Damaged in storage'] }


const round3 = (n) => Math.round(n * 1000) / 1000

export function createSeedStock(products, bills, users, today) {
  // Never later than the moment of seeding, so later real actions always sort after seeded history.
  const at = (date, hour) => new Date(Math.min(new Date(`${date}T${String(hour).padStart(2, '0')}:00:00`).getTime(), today.getTime())).toISOString()
  const actor = users[0]?.name ?? 'Owner'
  const sold = new Map()
  for (const bill of bills) for (const item of bill.items) sold.set(item.productId, round3((sold.get(item.productId) ?? 0) + item.qty))

  const events = []
  products.forEach((product, i) => {
    const number = i + 1
    const [target] = TARGETS[i]
    const received = STOCK_IN[number]?.[0] ?? 0
    const added = INCREASE[number]?.[0] ?? 0
    const removed = DECREASE[number]?.[0] ?? 0
    const opening = round3(target + (sold.get(product.id) ?? 0) - received - added + removed)
    const base = { productId: product.id, productName: product.name, unit: product.unit, actor, billId: '', reference: '' }
    events.push({ ...base, type: 'Opening balance', qtyDelta: opening, reason: 'Opening stock', at: at(daysBefore(today, 180), 9) })
    if (STOCK_IN[number]) events.push({ ...base, type: 'Stock in', qtyDelta: received, reason: STOCK_IN[number][1], at: at(daysBefore(today, 178), 10) })
    if (INCREASE[number]) events.push({ ...base, type: 'Adjustment', qtyDelta: added, reason: INCREASE[number][1], at: at(daysBefore(today, 5), 15) })
    if (DECREASE[number]) events.push({ ...base, type: 'Adjustment', qtyDelta: -removed, reason: DECREASE[number][1], at: at(daysBefore(today, 2), 11) })
  })
  for (const bill of bills) {
    for (const item of bill.items) {
      const product = products.find((p) => p.id === item.productId)
      events.push({ productId: product.id, productName: product.name, unit: product.unit, actor, type: 'Sale', qtyDelta: -item.qty, billId: bill.id, reference: bill.number, reason: `Sale on bill ${bill.number}`, at: at(bill.date, 12) })
    }
  }

  const ordered = events.map((event, order) => ({ event, order })).sort((a, b) => a.event.at.localeCompare(b.event.at) || a.order - b.order)
  const balance = new Map()
  const stockMovements = ordered.map(({ event }, n) => {
    const before = balance.get(event.productId) ?? 0
    const after = round3(before + event.qtyDelta)
    balance.set(event.productId, after)
    const { productId, productName, type, qtyDelta, unit, reference, billId, reason, actor: by, at: when } = event
    return { id: `mov-${String(n + 1).padStart(4, '0')}`, productId, productName, type, qtyDelta, before, after, unit, reference, billId, reason, actor: by, at: when }
  })
  const stocked = products.map((product, i) => ({ ...product, stockQty: balance.get(product.id) ?? 0, lowStockThreshold: TARGETS[i][1] }))
  return { products: stocked, stockMovements }
}
