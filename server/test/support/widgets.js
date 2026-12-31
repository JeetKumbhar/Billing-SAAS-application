// A tiny tenant-owned "widget" resource, written exactly the way every real feature (products, customers, bills...)
// must be: tenant id from req.ctx only, repository methods take businessId first, references are checked against the
// same business. Used by the isolation tests to drive the REAL auth, session and tenant middleware.
import { Aggregator, Query } from 'mingo'
import { z } from 'zod'
import { errors } from '../../src/lib/errors.js'
import { requireSameTenantRefs, tenantFilter, tenantPipeline } from '../../src/lib/tenant.js'
import { escapeRegex } from '../../src/modules/businesses/business.queries.js'
import { requirePermission } from '../../src/middleware/auth.js'
import { validate } from '../../src/middleware/core.js'
import { newId } from './memoryRepos.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i)
const createBody = z.strictObject({ name: z.string().trim().min(1).max(60), qty: z.number().int().min(0).default(0), priceMinor: z.number().int().min(0).default(0), parentId: objectId.optional() })
const patchBody = createBody.partial().refine((o) => Object.keys(o).length > 0)
const listQuery = z.strictObject({ search: z.string().trim().max(60).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(10) })
const idParams = z.strictObject({ id: z.string().max(64) })

const clone = (o) => (o ? structuredClone(o) : null)
const run = (filter, docs) => docs.filter((d) => new Query(filter).test(d))

// Same interface as createTenantRepository(Model), over an array. Uses the real tenantFilter/tenantPipeline helpers.
export function createMemoryTenantRepo(rows) {
  const scoped = (b, f) => run(tenantFilter(b, f), rows)
  const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
  return {
    async findById(b, id) { return isId(id) ? clone(scoped(b, { id })[0]) : null },
    async list(b, { filter = {}, page = 1, pageSize = 20 } = {}) {
      const all = scoped(b, filter)
      return { items: clone(all.slice((page - 1) * pageSize, page * pageSize)), total: all.length }
    },
    async count(b, filter = {}) { return scoped(b, filter).length },
    async create(b, data) {
      tenantFilter(b, {})
      if ('businessId' in data) throw new Error('businessId in data')
      const row = { ...data, businessId: b, id: newId() }
      rows.push(row)
      return clone(row)
    },
    async update(b, id, patch) {
      if ('businessId' in patch) throw new Error('businessId in patch')
      const row = scoped(b, { id })[0]
      if (!row) return null
      Object.assign(row, patch)
      return clone(row)
    },
    async remove(b, id) {
      const row = scoped(b, { id })[0]
      if (!row) return false
      rows.splice(rows.indexOf(row), 1)
      return true
    },
    async aggregate(b, pipeline) {
      tenantPipeline(b, pipeline) // validates: no joins, no businessId in $match
      return new Aggregator(pipeline).run(clone(scoped(b, {})))
    },
    async allExist(b, ids) {
      const unique = [...new Set(ids.map(String))]
      return unique.every(isId) && scoped(b, { id: { $in: unique } }).length === unique.length
    },
  }
}

export function registerWidgetRoutes(router, ref) {
  const repo = () => ref.widgets
  const view = (w) => (w ? { id: w.id, name: w.name, qty: w.qty, priceMinor: w.priceMinor, parentId: w.parentId ?? null } : null)
  const manage = requirePermission('products.manage')
  const notFound = () => errors.notFound('Widget not found.')

  router.get('/widgets', validate({ query: listQuery }), async (req, res) => {
    const { search, page, pageSize } = req.valid.query
    const filter = search ? { name: { $regex: escapeRegex(search), $options: 'i' } } : {}
    const { items, total } = await repo().list(req.ctx.businessId, { filter, page, pageSize })
    res.json({ data: items.map(view), meta: { page, pageSize, total } })
  })
  router.get('/widgets/summary', async (req, res) => {
    const [row] = await repo().aggregate(req.ctx.businessId, [{ $group: { _id: null, count: { $sum: 1 }, totalQty: { $sum: '$qty' } } }])
    res.json({ data: { count: row?.count ?? 0, totalQty: row?.totalQty ?? 0 } })
  })
  router.get('/widgets/export', async (req, res) => {
    const { items } = await repo().list(req.ctx.businessId, { page: 1, pageSize: 1000 })
    res.type('text/csv').send(['name,qty', ...items.map((w) => `${w.name},${w.qty}`)].join('\n'))
  })
  router.get('/widgets/:id', validate({ params: idParams }), async (req, res) => {
    const w = await repo().findById(req.ctx.businessId, req.valid.params.id)
    if (!w) throw notFound()
    res.json({ data: view(w) })
  })
  router.post('/widgets', manage, validate({ body: createBody }), async (req, res) => {
    if (req.valid.body.parentId) await requireSameTenantRefs(repo(), req.ctx.businessId, req.valid.body.parentId, 'parentId')
    res.status(201).json({ data: view(await repo().create(req.ctx.businessId, req.valid.body)) })
  })
  router.patch('/widgets/:id', manage, validate({ params: idParams, body: patchBody }), async (req, res) => {
    if (req.valid.body.parentId) await requireSameTenantRefs(repo(), req.ctx.businessId, req.valid.body.parentId, 'parentId')
    const w = await repo().update(req.ctx.businessId, req.valid.params.id, req.valid.body)
    if (!w) throw notFound()
    res.json({ data: view(w) })
  })
  router.delete('/widgets/:id', manage, validate({ params: idParams }), async (req, res) => {
    if (!(await repo().remove(req.ctx.businessId, req.valid.params.id))) throw notFound()
    res.json({ data: { removed: true } })
  })
  router.post('/invoice-numbers', manage, async (req, res) => {
    res.status(201).json({ data: { number: await ref.deps.counters.next(req.ctx.businessId, 'invoice') } })
  })
}
