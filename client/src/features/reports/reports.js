// Report figures. Sales and payments follow the date range; "due now" is today's balance.
import { lineTotal } from '../../lib/billing.js'
import { selectBills } from '../../data/selectors.js'

export function selectReport(data, { from = '', to = '' }) {
  const inRange = (row) => (!from || row.date >= from) && (!to || row.date <= to)
  const allBills = selectBills(data)
  const bills = allBills.filter(inRange)
  const payments = data.payments.filter(inRange)
  const group = (rows, keyOf, amountOf) => {
    const map = new Map()
    rows.forEach((row) => map.set(keyOf(row), (map.get(keyOf(row)) ?? 0) + amountOf(row)))
    return [...map].map(([name, paise]) => ({ name, paise })).sort((a, b) => b.paise - a.paise)
  }

  const categoryOf = (item) => {
    const product = data.products.find((p) => p.id === item.productId)
    return data.categories.find((c) => c.id === product?.categoryId)?.name ?? 'Other'
  }
  const items = bills.flatMap((b) => b.items)

  return {
    billCount: bills.length,
    salesPaise: bills.reduce((s, b) => s + b.totalPaise, 0),
    receivedPaise: payments.reduce((s, p) => s + p.amountPaise, 0),
    outstandingPaise: allBills.reduce((s, b) => s + b.duePaise, 0),
    byCategory: group(items, categoryOf, lineTotal),
    byProduct: group(items, (i) => i.name, lineTotal).slice(0, 5),
    byMethod: group(payments, (p) => p.method || 'Not specified', (p) => p.amountPaise),
    customers: data.customers
      .map((c) => {
        const own = bills.filter((b) => b.customerId === c.id)
        const ids = new Set(allBills.filter((b) => b.customerId === c.id).map((b) => b.id))
        return {
          id: c.id,
          name: c.name,
          billCount: own.length,
          billedPaise: own.reduce((s, b) => s + b.totalPaise, 0),
          receivedPaise: payments.filter((p) => ids.has(p.billId)).reduce((s, p) => s + p.amountPaise, 0),
          duePaise: allBills.filter((b) => b.customerId === c.id).reduce((s, b) => s + b.duePaise, 0),
        }
      })
      .sort((a, b) => b.billedPaise - a.billedPaise),
  }
}
