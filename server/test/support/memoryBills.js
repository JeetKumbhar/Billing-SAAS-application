// In-memory bill repository with the same contract as src/modules/bills/bill.repository.js.
import { Query } from 'mingo'
import { assertBusinessId, tenantFilter } from '../../src/lib/tenant.js'
import { billFilter } from '../../src/modules/bills/bill.queries.js'
import { newId } from './memoryRepos.js'

const dup = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))

export function createMemoryBills(state, now) {
  state.bills = []
  let seq = 0
  const scoped = (b, f = {}) => state.bills.filter((d) => new Query(tenantFilter(b, f)).test(d))
  const one = (b, id) => (isId(id) ? scoped(b, { id })[0] : null)
  const out = (r) => (r ? structuredClone(r) : null)
  const byNewest = (x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : y.numberSeq - x.numberSeq)
  const bills = {
    async create(b, data) {
      assertBusinessId(b)
      if (scoped(b, { number: data.number }).length || scoped(b, { series: data.series, numberSeq: data.numberSeq }).length) throw dup()
      if (data.idempotencyKey && scoped(b, { idempotencyKey: data.idempotencyKey }).length) throw dup()
      const row = { ...data, businessId: b, id: newId(), customerId: String(data.customerId), items: data.items.map((i) => ({ ...i, productId: String(i.productId) })), voidedAt: null, voidedBy: null, voidReason: null, createdAt: new Date(now() + ++seq), updatedAt: new Date(now()), _seq: seq }
      state.bills.push(row)
      return out(row)
    },
    async findById(b, id) { return out(one(b, id)) },
    async findByIdempotencyKey(b, key) { return out(scoped(b, { idempotencyKey: key })[0]) },
    async list(b, { sort, page = 1, pageSize = 20, ...query }) {
      const all = scoped(b, billFilter(query)).sort(sort === 'oldest' ? (x, y) => -byNewest(x, y) : byNewest)
      return { items: all.slice((page - 1) * pageSize, page * pageSize).map(({ items, taxSummary, sellerSnapshot, ...rest }) => structuredClone(rest)), total: all.length }
    },
    async countSince(b, since) { return scoped(b).filter((x) => +new Date(x.createdAt) >= since).length },
    async existsWithProduct(b, productId) { return isId(productId) && scoped(b).some((x) => x.items.some((i) => i.productId === productId)) },
    async markVoid(b, id, { by, reason, at }) {
      const row = one(b, id)
      if (!row || row.status !== 'FINAL' || row.paidPaise !== 0) return null
      Object.assign(row, { status: 'VOID', voidedAt: at, voidedBy: by, voidReason: reason, version: row.version + 1 })
      return out(row)
    },
    async productBillCounts(b, { since }) {
      const counts = new Map()
      for (const bill of scoped(b, { status: 'FINAL' }).filter((x) => +new Date(x.createdAt) >= since)) {
        for (const pid of new Set(bill.items.map((i) => i.productId))) {
          const c = counts.get(pid) ?? { productId: pid, billCount: 0, nameKey: bill.items.find((i) => i.productId === pid).nameSnapshot.toLowerCase() }
          c.billCount += 1; counts.set(pid, c)
        }
      }
      return [...counts.values()]
    },
    async customerTotals(b, customerId) {
      const rows = scoped(b, { status: 'FINAL', customerId: String(customerId) })
      return { billCount: rows.length, totalBilledPaise: rows.reduce((s, r) => s + r.totalPaise, 0), paidPaise: rows.reduce((s, r) => s + r.paidPaise, 0) }
    },
  }
  return { bills }
}
