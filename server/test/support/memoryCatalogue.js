// In-memory catalogue + image repositories and a fake Cloudinary, for the HTTP tests. They use the real tenantFilter
// and the same query builders as the MongoDB repositories. `state` arrays are always re-read (never captured) because
// the memory unit of work restores them by replacing the arrays on rollback.
import { Query } from 'mingo'
import { assertBusinessId, tenantFilter } from '../../src/lib/tenant.js'
import { productFilter } from '../../src/modules/catalogue/catalogue.queries.js'
import { newId } from './memoryRepos.js'

const clone = (o) => (o ? structuredClone(o) : null)
const dup = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const run = (filter, docs) => docs.filter((d) => new Query(filter).test(d))

export function createMemoryCatalogue(state, now) {
  Object.assign(state, { categories: [], products: [], imageIntents: [], imageCleanups: [] })
  const scoped = (list, b, f = {}) => run(tenantFilter(b, f), state[list])
  let seq = 0
  const stamp = () => new Date(now() + ++seq)

  const categories = {
    async findById(b, id) { return isId(id) ? clone(scoped('categories', b, { id })[0]) : null },
    async count(b) { return scoped('categories', b).length },
    async findByNameKey(b, nameKey) { return clone(scoped('categories', b, { nameKey })[0]) },
    async findManyByIds(b, ids) { const u = new Set(ids.map(String)); return clone(scoped('categories', b).filter((c) => u.has(c.id))) },
    async listAll(b, { active } = {}) { return clone(scoped('categories', b, active === undefined ? {} : { active }).sort((x, y) => (x.nameKey < y.nameKey ? -1 : 1))) },
    async create(b, data) {
      if (scoped('categories', b, { nameKey: data.nameKey }).length) throw dup()
      const row = { ...data, businessId: b, id: newId(), createdAt: stamp(), updatedAt: stamp() }
      state.categories.push(row)
      return clone(row)
    },
    async update(b, id, patch) {
      const row = isId(id) ? scoped('categories', b, { id })[0] : null
      if (!row) return null
      if (patch.nameKey && scoped('categories', b, { nameKey: patch.nameKey }).some((c) => c.id !== id)) throw dup()
      Object.assign(row, patch, { updatedAt: stamp() })
      return clone(row)
    },
    async remove(b, id) {
      const row = isId(id) ? scoped('categories', b, { id })[0] : null
      if (!row) return false
      state.categories.splice(state.categories.indexOf(row), 1)
      return true
    },
    async allExist(b, ids) { const u = [...new Set(ids.map(String))]; return u.every(isId) && scoped('categories', b).filter((c) => u.includes(c.id)).length === u.length },
  }

  const one = (b, id) => (isId(id) ? scoped('products', b, { id })[0] : null)
  const products = {
    async findById(b, id) { return clone(one(b, id)) },
    async count(b) { return scoped('products', b).length },
    async allExist(b, ids) { const u = [...new Set(ids.map(String))]; return u.every(isId) && scoped('products', b).filter((p) => u.includes(p.id)).length === u.length },
    async findManyByIds(b, ids) { const u = new Set(ids.map(String)); return clone(scoped('products', b).filter((p) => u.has(p.id))) },
    async list(b, { search, categoryId, active, page = 1, pageSize = 20 }) {
      const all = scoped('products', b, productFilter({ search, categoryId, active })).sort((x, y) => (x.nameKey < y.nameKey ? -1 : x.nameKey > y.nameKey ? 1 : x.id < y.id ? -1 : 1))
      return { items: clone(all.slice((page - 1) * pageSize, page * pageSize)), total: all.length }
    },
    async findByNameKey(b, nameKey) { return clone(scoped('products', b, { nameKey })[0]) },
    async create(b, data) {
      assertBusinessId(b)
      if (scoped('products', b, { nameKey: data.nameKey }).length) throw dup()
      const row = { stock: { qtyMilli: 0, lowStockMilli: 0 }, ...data, businessId: b, id: newId(), version: 0, createdAt: stamp(), updatedAt: stamp() }
      state.products.push(row)
      return clone(row)
    },
    async updateVersioned(b, id, expectedVersion, patch) {
      const row = one(b, id)
      if (!row || row.version !== expectedVersion) return null
      if (patch.nameKey && scoped('products', b, { nameKey: patch.nameKey }).some((p) => p.id !== id)) throw dup()
      Object.assign(row, patch, { version: row.version + 1, updatedAt: stamp() })
      return clone(row)
    },
    async remove(b, id) {
      const row = one(b, id)
      if (!row) return false
      state.products.splice(state.products.indexOf(row), 1)
      return true
    },
    async countByCategory(b, categoryId) { return scoped('products', b, { categoryId }).length },
    async countsByCategory(b) { const out = {}; for (const p of scoped('products', b)) out[p.categoryId] = (out[p.categoryId] ?? 0) + 1; return out },
    async reassignCategory(b, from, to) { const rows = scoped('products', b, { categoryId: from }); for (const p of rows) { p.categoryId = to; p.version += 1 } return rows.length },
    async setImage(b, id, { expectedPublicId, image }) {
      const row = one(b, id)
      if (!row || (expectedPublicId ? row.image?.publicId !== expectedPublicId : row.image)) return null
      row.image = clone(image); row.version += 1
      return clone(row)
    },
    async clearImage(b, id, { expectedPublicId }) {
      const row = one(b, id)
      if (!row || row.image?.publicId !== expectedPublicId) return null
      delete row.image; row.version += 1
      return clone(row)
    },
    async imageBytes(b) { return scoped('products', b).reduce((n, p) => n + (p.image?.bytes ?? 0), 0) },
    async setStatus(b, id, active) { const row = one(b, id); if (!row) return null; row.active = active; row.version += 1; return clone(row) },
    // Phase 23 stock primitives (same contract as the MongoDB repository).
    async incStock(b, id, deltaMilli, { minBeforeMilli } = {}) {
      const row = one(b, id)
      if (!row) return null
      const beforeMilli = row.stock?.qtyMilli ?? 0
      if (minBeforeMilli !== undefined && beforeMilli < minBeforeMilli) return null
      row.stock = { ...(row.stock ?? { lowStockMilli: 0 }), qtyMilli: beforeMilli + deltaMilli }
      return { beforeMilli, afterMilli: beforeMilli + deltaMilli, unit: row.unit, name: row.name }
    },
    async setLowStock(b, id, lowStockMilli) { const row = one(b, id); if (!row) return null; row.stock = { ...(row.stock ?? { qtyMilli: 0 }), lowStockMilli }; return clone(row) },
    async stockRows(b) {
      return scoped('products', b, { active: true }).sort((x, y) => (x.nameKey < y.nameKey ? -1 : 1)).map((p) => ({ id: p.id, name: p.name, unit: p.unit, qtyMilli: p.stock?.qtyMilli ?? 0, lowStockMilli: p.stock?.lowStockMilli ?? 0 }))
    },
  }

  const imageIntents = {
    async create(b, data) {
      if (state.imageIntents.some((i) => i.businessId === b && i.publicId === data.publicId)) throw dup()
      const row = { ...data, businessId: assertBusinessId(b), id: newId(), status: 'PENDING' }
      state.imageIntents.push(row)
      return clone(row)
    },
    async findByPublicId(b, productId, publicId) { return clone(state.imageIntents.find((i) => i.businessId === b && i.productId === productId && i.publicId === publicId)) },
    async countPending(b, productId, t) { return state.imageIntents.filter((i) => i.businessId === b && i.productId === productId && i.status === 'PENDING' && new Date(i.expiresAt).getTime() > t).length },
    async setStatus(b, id, from, to) { const row = state.imageIntents.find((i) => i.id === id && i.businessId === b && i.status === from); if (!row) return null; row.status = to; return clone(row) },
    async expireDue(t) { const due = state.imageIntents.filter((i) => i.status === 'PENDING' && new Date(i.expiresAt).getTime() <= t); due.forEach((i) => { i.status = 'EXPIRED' }); return clone(due) },
  }
  const imageCleanup = {
    async enqueue(b, publicId, reason, t) { if (!state.imageCleanups.some((j) => j.publicId === publicId)) state.imageCleanups.push({ id: newId(), businessId: b, publicId, reason, status: 'PENDING', attempts: 0, nextAttemptAt: t }) },
    async due(t, limit = 50) { return clone(state.imageCleanups.filter((j) => j.status === 'PENDING' && j.nextAttemptAt <= t).slice(0, limit)) },
    async markDone(id) { state.imageCleanups.find((j) => j.id === id).status = 'DONE' },
    async markRetry(id, { nextAttemptAt, failed, error }) { const j = state.imageCleanups.find((x) => x.id === id); j.attempts += 1; j.status = failed ? 'FAILED' : 'PENDING'; j.nextAttemptAt = nextAttemptAt; j.lastError = error },
  }
  return { categories, products, imageIntents, imageCleanup }
}

// Fake Cloudinary. `upload()` plays the browser's direct upload using the signed parameters the server handed out.
export function createFakeCloudinary({ cloudName = 'demo-cloud' } = {}) {
  const assets = new Map()
  const fake = {
    cloudName, assets, deleted: [], signCalls: [], failDeletes: false, failLookup: false,
    signUpload(args) {
      fake.signCalls.push(args)
      return { url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, fields: { api_key: 'fake-key', timestamp: args.timestamp, folder: args.folder, public_id: args.publicId, allowed_formats: 'jpg,png,webp', signature: 'fake-signature' } }
    },
    async getResource(publicId) { if (fake.failLookup) throw new Error('down'); return assets.get(publicId) ? { ...assets.get(publicId) } : null },
    async deleteResource(publicId) { if (fake.failDeletes) throw new Error('down'); assets.delete(publicId); fake.deleted.push(publicId); return 'ok' },
    upload(publicId, over = {}) {
      assets.set(publicId, { publicId, resourceType: 'image', type: 'upload', format: 'jpg', bytes: 500_000, width: 1200, height: 900, version: 1, secureUrl: `https://res.cloudinary.com/${cloudName}/image/upload/v1/${publicId}.jpg`, ...over })
    },
  }
  return fake
}
