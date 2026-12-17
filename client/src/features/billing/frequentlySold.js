// Ranked by how many distinct bills contain a product, so units are never compared.
import { daysBefore, toISODate } from '../../lib/dates.js'

export const WINDOW_DAYS = 30
export const LIMIT = 4

export function sellableProducts({ products, categories }) {
  const active = new Set(categories.filter((c) => c.active).map((c) => c.id))
  return products.filter((p) => p.active && active.has(p.categoryId)).sort((a, b) => a.name.localeCompare(b.name))
}

export function frequentlySold(data, today = new Date()) {
  const from = daysBefore(today, WINDOW_DAYS - 1)
  const to = toISODate(today)
  const counts = new Map()
  data.bills
    .filter((bill) => bill.status !== 'cancelled' && bill.date >= from && bill.date <= to)
    .forEach((bill) => {
      new Set(bill.items.map((item) => item.productId)).forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1))
    })
  return sellableProducts(data)
    .filter((product) => counts.has(product.id))
    .sort((a, b) => counts.get(b.id) - counts.get(a.id))
    .slice(0, LIMIT)
}
