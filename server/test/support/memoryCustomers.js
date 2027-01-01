// In-memory customer repository with the same contract as src/modules/customers/customer.repository.js.
import { Query } from 'mingo'
import { assertBusinessId, tenantFilter } from '../../src/lib/tenant.js'
import { customerFilter } from '../../src/modules/customers/customer.queries.js'
import { newId } from './memoryRepos.js'

const clone = (o) => (o ? structuredClone(o) : null)
const dup = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))

export function createMemoryCustomers(state, now) {
  state.customers = []
  let seq = 0
  const stamp = () => new Date(now() + ++seq)
  const scoped = (b, f = {}) => state.customers.filter((d) => new Query(tenantFilter(b, f)).test(d))
  const one = (b, id) => (isId(id) ? scoped(b, { id })[0] : null)
  const byName = (x, y) => (x.nameKey < y.nameKey ? -1 : x.nameKey > y.nameKey ? 1 : x.id < y.id ? -1 : 1)
  const order = (rows, sort) => rows.sort(sort === 'recent' ? (x, y) => (+new Date(y.createdAt) - +new Date(x.createdAt)) || (y._seq - x._seq) : byName)
  const out = (r) => { if (!r) return null; const { _seq, ...rest } = r; return structuredClone(rest) }

  const customers = {
    async findById(b, id) { return out(one(b, id)) },
    async count(b) { return scoped(b).length },
    async list(b, { search, active, stateCode, hasGstin, sort, page = 1, pageSize = 20 }) {
      const all = order(scoped(b, customerFilter({ search, active, stateCode, hasGstin })), sort)
      return { items: all.slice((page - 1) * pageSize, page * pageSize).map(out), total: all.length }
    },
    async findByMobile(b, mobile) { return out(scoped(b, { mobile })[0]) },
    async findByNameKey(b, key, { limit = 11 } = {}) { return order(scoped(b, { active: true, nameKey: key }), 'name').slice(0, limit).map(out) },
    async suggest(b, { search, limit = 10 }) { return order(scoped(b, customerFilter({ search, active: true })), 'name').slice(0, limit).map(out) },
    async create(b, data) {
      assertBusinessId(b)
      if (scoped(b, { mobile: data.mobile }).length) throw dup()
      const row = { ...data, businessId: b, id: newId(), version: 0, createdAt: stamp(), updatedAt: stamp(), _seq: (seq += 1) }
      state.customers.push(row)
      return out(row)
    },
    async updateVersioned(b, id, expectedVersion, patch) {
      const row = one(b, id)
      if (!row || row.version !== expectedVersion) return null
      if (patch.mobile && scoped(b, { mobile: patch.mobile }).some((c) => c.id !== id)) throw dup()
      Object.assign(row, patch, { version: row.version + 1, updatedAt: stamp() })
      return out(row)
    },
    async setStatus(b, id, active) { const row = one(b, id); if (!row) return null; row.active = active; row.version += 1; return out(row) },
  }
  return { customers }
}
