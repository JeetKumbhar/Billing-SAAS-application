import mongoose from 'mongoose'
import { beforeAll, describe, expect, it } from 'vitest'
import { TenantScopeError, assertBusinessId, createTenantRepository, tenantFilter, tenantPipeline, tenantPlugin } from '../src/lib/tenant.js'
import { trustFilter } from '../src/lib/trust.js'
import { Counter } from '../src/modules/counters/counter.model.js'

// None of these touch a database: the guards run before Mongoose would talk to MongoDB, so a rejection proves
// the query never left the process. (A scoped query would try to connect, so scoped cases only check the filter.)
const schema = new mongoose.Schema({ name: String, qty: Number })
schema.plugin(tenantPlugin)
const Thing = mongoose.models.GuardThing ?? mongoose.model('GuardThing', schema)
const A = 'a'.repeat(24)
const B = 'b'.repeat(24)
const rejectsScope = (p) => expect(p).rejects.toBeInstanceOf(TenantScopeError)

beforeAll(() => { mongoose.set('sanitizeFilter', true) })

describe('tenantPlugin refuses unscoped access', () => {
  it('requires a businessId on every document and cannot be edited after creation', async () => {
    await expect(new Thing({ name: 'x' }).validate()).rejects.toThrow(/businessId/)
    expect(Thing.schema.path('businessId').options).toMatchObject({ required: true, immutable: true })
    await expect(new Thing({ name: 'x', businessId: A }).validate()).resolves.toBeUndefined()
  })
  it('refuses reads without a businessId', async () => {
    await rejectsScope(Thing.find({}).exec())
    await rejectsScope(Thing.find({ name: 'x' }).exec())
    await rejectsScope(Thing.findOne({ _id: B }).exec())
    await rejectsScope(Thing.countDocuments({}).exec())
    await rejectsScope(Thing.distinct('name', {}).exec())
    await rejectsScope(Thing.estimatedDocumentCount().exec())
  })
  it('refuses writes and deletes without a businessId', async () => {
    await rejectsScope(Thing.updateMany({}, { $set: { qty: 1 } }).exec())
    await rejectsScope(Thing.updateOne({ _id: A }, { $set: { qty: 1 } }).exec())
    await rejectsScope(Thing.deleteMany({}).exec())
    await rejectsScope(Thing.deleteOne({ _id: A }).exec())
    await rejectsScope(Thing.findOneAndUpdate({ _id: A }, { $set: { qty: 1 } }).exec())
    await rejectsScope(Thing.findOneAndDelete({ _id: A }).exec())
    await rejectsScope(Thing.replaceOne({ _id: A }, { name: 'x', businessId: A }).exec())
  })
  it('does not accept look-alike scoping (operators, $or, arrays)', async () => {
    await rejectsScope(Thing.find({ businessId: { $ne: A } }).exec())
    await rejectsScope(Thing.find({ businessId: { $in: [A, B] } }).exec())
    await rejectsScope(Thing.find({ $or: [{ businessId: A }, { businessId: B }] }).exec())
    await rejectsScope(Thing.find({ businessId: 'not-an-id' }).exec())
  })
  it('refuses to move a record to another business', async () => {
    await rejectsScope(Thing.updateOne({ _id: A, businessId: A }, { $set: { businessId: B } }).exec())
    await rejectsScope(Thing.findOneAndUpdate({ businessId: A }, { businessId: B }).exec())
  })
  it('refuses unscoped or joining aggregations and inserts without a businessId', async () => {
    await rejectsScope(Thing.aggregate([{ $match: { name: 'x' } }]).exec())
    await rejectsScope(Thing.aggregate([{ $group: { _id: null } }]).exec())
    await rejectsScope(Thing.aggregate([{ $match: { businessId: new mongoose.Types.ObjectId(A) } }, { $lookup: { from: 'users', localField: 'a', foreignField: 'b', as: 'u' } }]).exec())
    await rejectsScope(Thing.insertMany([{ name: 'x' }]))
  })
  it('has no way to switch the guard off', () => {
    return rejectsScope(Thing.find({}).setOptions({ crossTenant: true, skipTenantGuard: true }).exec())
  })
})

describe('tenant filter and pipeline helpers', () => {
  it('pin the filter to the business and reject smuggled ids', () => {
    expect(tenantFilter(A, { name: 'x' })).toEqual({ name: 'x', businessId: A })
    expect(() => tenantFilter('abc')).toThrow(TenantScopeError)
    expect(() => tenantFilter(undefined)).toThrow(TenantScopeError)
    expect(() => tenantFilter({ $ne: A })).toThrow(TenantScopeError)
    expect(() => tenantFilter(A, { businessId: B })).toThrow(TenantScopeError)
    expect(() => tenantFilter(A, { BusinessId: B })).toThrow(TenantScopeError)
    expect(() => tenantFilter(A, { $where: '1' })).toThrow(TenantScopeError)
    expect(() => assertBusinessId(A)).not.toThrow()
  })
  it('puts a cast $match first and refuses joins and a caller-supplied businessId', () => {
    const p = tenantPipeline(A, [{ $group: { _id: null, n: { $sum: 1 } } }])
    expect(p[0].$match.businessId).toBeInstanceOf(mongoose.Types.ObjectId)
    expect(String(p[0].$match.businessId)).toBe(A)
    for (const stage of ['$lookup', '$graphLookup', '$unionWith', '$merge', '$out']) expect(() => tenantPipeline(A, [{ [stage]: {} }])).toThrow(TenantScopeError)
    expect(() => tenantPipeline(A, [{ $match: { businessId: B } }])).toThrow(TenantScopeError)
  })
  it('scoped filters cast cleanly under sanitizeFilter', () => {
    const q = Thing.find(trustFilter(tenantFilter(A, { _id: B, qty: { $gte: 1 } })))
    q._castConditions()
    expect(q.error()).toBeFalsy()
    expect(String(q.getFilter().businessId)).toBe(A)
  })
})

describe('createTenantRepository', () => {
  const repo = createTenantRepository(Thing)
  it('requires a valid businessId first, before any database call', async () => {
    await rejectsScope(repo.findById('nope', A))
    await rejectsScope(repo.list(undefined))
    await rejectsScope(repo.count('x'))
    await rejectsScope(repo.create(null, { name: 'x' }))
    await rejectsScope(repo.update('x', A, {}))
    await rejectsScope(repo.remove('x', A))
    await rejectsScope(repo.aggregate('x', []))
  })
  it('refuses a businessId inside data, patches or filters', async () => {
    await rejectsScope(repo.create(A, { name: 'x', businessId: B }))
    await rejectsScope(repo.update(A, B, { businessId: A }))
    await rejectsScope(repo.list(A, { filter: { businessId: B } }))
    await rejectsScope(repo.findOne(A, { BUSINESSID: B }))
  })
  it('treats malformed ids as not found without querying', async () => {
    expect(await repo.findById(A, 'bad')).toBeNull()
    expect(await repo.update(A, 'bad', { name: 'x' })).toBeNull()
    expect(await repo.remove(A, 'bad')).toBe(false)
    expect(await repo.allExist(A, ['bad'])).toBe(false)
    expect(await repo.allExist(A, [])).toBe(true)
  })
  it('the Counter model is tenant-guarded too', async () => {
    await rejectsScope(Counter.findOneAndUpdate({ key: 'invoice' }, { $inc: { seq: 1 } }, { upsert: true }).exec())
    expect(Counter.schema.path('businessId').options.required).toBe(true)
    expect(Counter.schema.indexes().some(([f, o]) => f.businessId === 1 && f.key === 1 && o.unique)).toBe(true)
  })
})
