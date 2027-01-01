// In-memory stock movement repository with the same contract as src/modules/inventory/stock.repository.js.
// Append-only (no update/remove), unique (businessId, opKey), tenant-scoped through the real tenantFilter.
import { Query } from 'mingo'
import { assertBusinessId, tenantFilter } from '../../src/lib/tenant.js'
import { movementFilter } from '../../src/modules/inventory/inventory.queries.js'
import { newId } from './memoryRepos.js'

const dup = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const strip = ({ _seq, ...rest }) => structuredClone(rest)

export function createMemoryInventory(state) {
  state.stockMovements = []
  let seq = 0
  const scoped = (b, f = {}) => state.stockMovements.filter((d) => new Query(tenantFilter(b, f)).test(d))
  const stockMovements = {
    async create(b, data) {
      assertBusinessId(b)
      if (scoped(b, { opKey: data.opKey }).length) throw dup()
      const row = { requestHash: null, reason: null, note: null, refId: null, actorUserId: null, unit: null, ...data, businessId: b, id: newId(), _seq: (seq += 1) }
      state.stockMovements.push(row)
      return strip(row)
    },
    async findByOpKey(b, opKey) { const r = scoped(b, { opKey })[0]; return r ? strip(r) : null },
    async findByRef(b, refType, refId, type) { return scoped(b, { refType, refId: String(refId), type }).sort((x, y) => x._seq - y._seq).map(strip) },
    async countForProduct(b, productId) { return isId(productId) ? scoped(b, { productId }).length : 0 },
    async list(b, { productId, type, from, to, page = 1, pageSize = 20 } = {}) {
      if (productId !== undefined && !isId(productId)) return { items: [], total: 0 }
      const all = scoped(b, movementFilter({ productId, type, from, to })).sort((x, y) => (+new Date(y.at) - +new Date(x.at)) || (y._seq - x._seq))
      return { items: all.slice((page - 1) * pageSize, page * pageSize).map(strip), total: all.length }
    },
    async sumsByProduct(b) {
      const out = {}
      for (const m of scoped(b)) { out[m.productId] ??= { totalMilli: 0, movements: 0 }; out[m.productId].totalMilli += m.deltaMilli; out[m.productId].movements += 1 }
      return out
    },
  }
  return { stockMovements }
}
