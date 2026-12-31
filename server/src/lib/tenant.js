import mongoose from 'mongoose'
import { errors } from './errors.js'
import { trustFilter } from './trust.js'

/**
 * Tenant scoping for every tenant-owned collection (products, customers, bills, payments, stock, ...).
 *
 * Two layers, so one mistake cannot leak data:
 *   1. tenantPlugin: a Mongoose plugin that (a) adds a required, immutable businessId, (b) REFUSES to run any query,
 *      update, delete or aggregate that is not scoped to a businessId, and (c) refuses cross-collection joins.
 *      There is deliberately NO bypass option: jobs that span tenants must loop over businesses and query each one.
 *   2. createTenantRepository: the only way feature code should read and write those collections. Every method takes
 *      the businessId first, and it always comes from req.ctx.businessId (the signed-in session), never from the client.
 *
 * Platform collections (Business, User, Membership, Plan, Subscription, AuditLog) are not tenant-owned and do not
 * use the plugin; they are only reached through Admin routes or with ids taken from the session context.
 */

export class TenantScopeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TenantScopeError'
    this.code = 'TENANT_SCOPE_MISSING'
  }
}

const OBJECT_ID = /^[a-f\d]{24}$/i
export const isObjectId = (v) => (typeof v === 'string' && OBJECT_ID.test(v)) || v instanceof mongoose.Types.ObjectId
const isPlain = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
const FORBIDDEN_STAGES = ['$lookup', '$graphLookup', '$unionWith', '$merge', '$out']

export function assertBusinessId(businessId) {
  if (!isObjectId(businessId)) throw new TenantScopeError('A valid businessId is required for tenant data access.')
  return String(businessId)
}

// A scoped filter pins businessId to a single id. {businessId: {$ne: x}}, $in or $or tricks do not count as scoped.
export function isScopedFilter(filter) {
  return isPlain(filter) && Object.prototype.hasOwnProperty.call(filter, 'businessId') && isObjectId(filter.businessId)
}

export function tenantFilter(businessId, filter = {}) {
  const id = assertBusinessId(businessId)
  if (!isPlain(filter)) throw new TenantScopeError('Filter must be a plain object.')
  if (Object.keys(filter).some((k) => k.toLowerCase() === 'businessid')) throw new TenantScopeError('Do not pass businessId inside the filter; it is added by the repository.')
  if ('$where' in filter) throw new TenantScopeError('$where is not allowed.')
  return { ...filter, businessId: id }
}

// Aggregations do not auto-cast, so the businessId is cast to an ObjectId here. Joins to other collections are refused.
export function tenantPipeline(businessId, pipeline = []) {
  const id = assertBusinessId(businessId)
  for (const stage of pipeline) {
    const name = Object.keys(stage ?? {})[0]
    if (FORBIDDEN_STAGES.includes(name)) throw new TenantScopeError(`Aggregation stage ${name} is not allowed on tenant data.`)
    if (name === '$match' && Object.keys(stage.$match).some((k) => k.toLowerCase() === 'businessid')) throw new TenantScopeError('Do not pass businessId in a $match; it is added by the repository.')
  }
  return [{ $match: { businessId: new mongoose.Types.ObjectId(id) } }, ...pipeline]
}

const pipelineIsScoped = (pipeline) => {
  const [first] = pipeline
  const scoped = isPlain(first?.$match) && isObjectId(first.$match.businessId)
  const joins = pipeline.some((s) => FORBIDDEN_STAGES.includes(Object.keys(s ?? {})[0]))
  return scoped && !joins
}

const QUERY_OPS = ['find', 'findOne', 'countDocuments', 'count', 'distinct', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace']

export function tenantPlugin(schema) {
  schema.add({ businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, immutable: true, index: true } })

  schema.pre(QUERY_OPS, function guardQuery() {
    if (!isScopedFilter(this.getFilter())) {
      throw new TenantScopeError(`Unscoped ${this.op} on ${this.model.modelName}: the filter must include a businessId. Use the tenant repository.`)
    }
    const update = this.getUpdate?.()
    if (update) {
      const text = JSON.stringify(update)
      if (/"businessId"/i.test(text)) throw new TenantScopeError('businessId can never be changed.')
    }
  })
  schema.pre('estimatedDocumentCount', function () {
    throw new TenantScopeError('estimatedDocumentCount is not tenant-scoped; use countDocuments through the tenant repository.')
  })
  schema.pre('aggregate', function guardAggregate() {
    if (!pipelineIsScoped(this.pipeline())) {
      throw new TenantScopeError(`Unscoped aggregate on ${this.model().modelName}: the first stage must be $match on businessId, with no joins.`)
    }
  })
  // Mongoose 9 passes the documents as the first argument (older versions passed `next` first); accept either.
  schema.pre('insertMany', function guardInsertMany(...args) {
    const docs = args.find(Array.isArray) ?? []
    for (const d of docs) if (!isObjectId(d?.businessId)) throw new TenantScopeError('Every inserted document needs a businessId.')
  })
}

// Generic repository. Feature repositories wrap this (or copy its pattern) and map documents to plain objects.
export function createTenantRepository(Model, { toDoc = (d) => (d?.toObject ? { ...d.toObject(), id: String(d._id) } : d) } = {}) {
  const idOk = (id) => isObjectId(id)
  return {
    async findById(businessId, id, opts) {
      if (!idOk(id)) return null
      return toDoc(await Model.findOne(tenantFilter(businessId, { _id: id })).session(opts?.session ?? null))
    },
    async findOne(businessId, filter, opts) {
      return toDoc(await Model.findOne(trustFilter(tenantFilter(businessId, filter))).session(opts?.session ?? null))
    },
    async list(businessId, { filter = {}, sort = { _id: 1 }, page = 1, pageSize = 20 } = {}, opts) {
      const f = trustFilter(tenantFilter(businessId, filter))
      const [items, total] = await Promise.all([
        Model.find(f).sort(sort).skip((page - 1) * pageSize).limit(pageSize).session(opts?.session ?? null),
        Model.countDocuments(f).session(opts?.session ?? null),
      ])
      return { items: items.map(toDoc), total }
    },
    async count(businessId, filter = {}) {
      return Model.countDocuments(trustFilter(tenantFilter(businessId, filter)))
    },
    async create(businessId, data, opts) {
      const id = assertBusinessId(businessId)
      if (Object.keys(data ?? {}).some((k) => k.toLowerCase() === 'businessid')) throw new TenantScopeError('Do not pass businessId in data; it is set by the repository.')
      const [doc] = await Model.create([{ ...data, businessId: id }], opts?.session ? { session: opts.session } : {})
      return toDoc(doc)
    },
    async update(businessId, id, patch, opts) {
      if (!idOk(id)) return null
      if (Object.keys(patch ?? {}).some((k) => k.toLowerCase() === 'businessid')) throw new TenantScopeError('businessId can never be changed.')
      return toDoc(await Model.findOneAndUpdate(tenantFilter(businessId, { _id: id }), { $set: patch }, { returnDocument: 'after', runValidators: true, ...(opts?.session ? { session: opts.session } : {}) }))
    },
    async remove(businessId, id, opts) {
      if (!idOk(id)) return false
      const r = await Model.deleteOne(tenantFilter(businessId, { _id: id }), opts?.session ? { session: opts.session } : {})
      return r.deletedCount === 1
    },
    async aggregate(businessId, pipeline) {
      return Model.aggregate(tenantPipeline(businessId, pipeline))
    },
    // Cross-tenant reference check: true only if EVERY id exists inside this business.
    async allExist(businessId, ids) {
      const unique = [...new Set(ids.map(String))]
      if (unique.some((i) => !idOk(i))) return false
      if (unique.length === 0) return true
      return (await Model.countDocuments(trustFilter(tenantFilter(businessId, { _id: { $in: unique } })))) === unique.length
    },
  }
}

// For service code that receives a referenced id from a request body and must prove it belongs to the active business.
export async function requireSameTenantRefs(repo, businessId, ids, field) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((v) => v !== undefined && v !== null)
  if (!(await repo.allExist(businessId, list))) throw errors.validation({ [field]: 'This item was not found in your business.' })
}
