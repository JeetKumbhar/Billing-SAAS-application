// Runs the SAME expectations against the real MongoDB repositories using an in-memory MongoDB.
// Skipped unless RUN_DB_TESTS=1 (npm run test:db). It downloads a MongoDB binary on first run,
// so it needs normal internet access. It was NOT run in the build sandbox for Phase 17.
import mongoose from 'mongoose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createMemoryRepos } from './support/memoryRepos.js'

const run = process.env.RUN_DB_TESTS === '1'

async function mongoRepos() {
  const { MongoMemoryReplSet } = await import('mongodb-memory-server')
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  // Same global settings as production (src/db/connection.js). Without sanitizeFilter the earlier operator bug was invisible here.
  mongoose.set('strictQuery', true)
  mongoose.set('sanitizeFilter', true)
  await mongoose.connect(server.getUri(), { autoIndex: true })
  const [{ userRepository }, { membershipRepository }, { businessRepository }, { auditRepository }, { User }, { Business }, { Membership }, { AuditLog }] = await Promise.all([
    import('../src/modules/users/user.repository.js'),
    import('../src/modules/memberships/membership.repository.js'),
    import('../src/modules/businesses/business.repository.js'),
    import('../src/modules/audit/audit.repository.js'),
    import('../src/modules/users/user.model.js'),
    import('../src/modules/businesses/business.model.js'),
    import('../src/modules/memberships/membership.model.js'),
    import('../src/modules/audit/audit.model.js'),
  ])
  for (const m of [User, Business, Membership, AuditLog]) await m.syncIndexes()
  return { server, users: userRepository, memberships: membershipRepository, businesses: businessRepository, audit: auditRepository, models: { Business, Membership, AuditLog } }
}

describe.skipIf(!run)('MongoDB repositories', () => {
  let ctx
  beforeAll(async () => { ctx = await mongoRepos() }, 120_000)
  afterAll(async () => { await mongoose.disconnect(); await ctx?.server.stop() })

  it('creates users, finds by email/mobile and enforces unique identifiers', async () => {
    const u = await ctx.users.create({ name: 'A', email: 'a@x.test', mobile: '9876543210', passwordHash: 'h' })
    expect(u.id).toMatch(/^[a-f\d]{24}$/)
    expect((await ctx.users.findByIdentifier({ type: 'email', value: 'a@x.test' })).id).toBe(u.id)
    expect((await ctx.users.findByIdentifier({ type: 'mobile', value: '9876543210' })).passwordHash).toBe('h')
    await expect(ctx.users.create({ name: 'B', email: 'a@x.test', passwordHash: 'h' })).rejects.toThrow()
    await expect(ctx.users.create({ name: 'C', passwordHash: 'h' })).rejects.toThrow()
    expect(await ctx.users.findById('not-an-id')).toBeNull()
  })

  it('locks after repeated failures, clears on success, and bumps sessionVersion on password change', async () => {
    const u = await ctx.users.create({ name: 'L', email: 'l@x.test', passwordHash: 'h' })
    let after
    for (let i = 0; i < 3; i++) after = await ctx.users.registerFailedLogin(u.id, { now: 1000, max: 3, lockMs: 5000 })
    expect(new Date(after.lockedUntil).getTime()).toBe(6000)
    expect(after.failedLogins).toBe(0)
    const ok = await ctx.users.markLoginSuccess(u.id, 2000)
    expect(ok.lockedUntil).toBeNull()
    const changed = await ctx.users.setPassword(u.id, 'new')
    expect(changed.sessionVersion).toBe(1)
    expect(changed.passwordHash).toBe('new')
  })

  it('allows only one active primary owner per business', async () => {
    const b = await ctx.models.Business.create({ name: 'Biz', slug: 'biz', status: 'ACTIVE' })
    const u1 = await ctx.users.create({ name: 'O1', email: 'o1@x.test', passwordHash: 'h' })
    const u2 = await ctx.users.create({ name: 'O2', email: 'o2@x.test', passwordHash: 'h' })
    await ctx.models.Membership.create({ userId: u1.id, businessId: b._id, role: 'OWNER', isPrimaryOwner: true })
    await expect(ctx.models.Membership.create({ userId: u2.id, businessId: b._id, role: 'OWNER', isPrimaryOwner: true })).rejects.toThrow()
    await ctx.models.Membership.create({ userId: u2.id, businessId: b._id, role: 'STAFF', isPrimaryOwner: false })
    const list = await ctx.memberships.findActiveByUser(u1.id)
    expect(list).toHaveLength(1)
    expect(list[0].businessId).toBe(String(b._id))
    expect((await ctx.businesses.findManyByIds([String(b._id)]))[0].name).toBe('Biz')
  })

  it('Phase 18: lists businesses with search/filter/sort, guards status moves and the primary-owner pointer', async () => {
    const mk = (name, slug, status) => ctx.businesses.create({ name, slug, status, contact: { mobile: null, email: null } })
    const a = await mk('Zed Co', 'zed-co', 'ACTIVE')
    await mk('Alpha.Co', 'alpha-co', 'PENDING')
    const list = await ctx.businesses.list({ search: 'alpha.co', status: undefined, sort: 'name', order: 'asc', page: 1, pageSize: 10 })
    expect(list.items.map((b) => b.slug)).toEqual(['alpha-co'])
    expect((await ctx.businesses.list({ status: 'ACTIVE', sort: 'name', order: 'asc', page: 1, pageSize: 1 })).total).toBeGreaterThanOrEqual(1)
    await expect(mk('Dup', 'zed-co', 'ACTIVE')).rejects.toThrow()
    expect(await ctx.businesses.transitionStatus(a.id, { from: 'PENDING', to: 'ACTIVE', by: a.id, now: 1 })).toBeNull()
    const moved = await ctx.businesses.transitionStatus(a.id, { from: 'ACTIVE', to: 'SUSPENDED', reason: 'r', by: a.id, now: 1 })
    expect(moved.status).toBe('SUSPENDED')
    expect(moved.statusHistory).toHaveLength(1)
    expect(await ctx.businesses.setPrimaryOwner(a.id, { expected: 'a'.repeat(24), membershipId: 'b'.repeat(24) })).toBeNull()
    expect((await ctx.businesses.setPrimaryOwner(a.id, { expected: null, membershipId: 'b'.repeat(24) })).primaryOwnerMembershipId).toBe('b'.repeat(24))
  })

  it('Phase 18: ownership demote/promote are conditional and keep history', async () => {
    const b = await ctx.businesses.create({ name: 'Own Co', slug: 'own-co', status: 'ACTIVE' })
    const u1 = await ctx.users.create({ name: 'P1', email: 'p1@x.test', passwordHash: 'h' })
    const u2 = await ctx.users.create({ name: 'P2', email: 'p2@x.test', passwordHash: 'h' })
    const m1 = await ctx.memberships.create({ userId: u1.id, businessId: b.id, role: 'OWNER', isPrimaryOwner: true })
    const demoted = await ctx.memberships.demotePrimaryOwner(m1.id, { to: 'REMOVED', by: u1.id, reason: 'sold', now: 5 })
    expect(demoted).toMatchObject({ status: 'REMOVED', isPrimaryOwner: false, role: 'STAFF' })
    expect(demoted.history).toHaveLength(1)
    expect(await ctx.memberships.demotePrimaryOwner(m1.id, { to: 'REMOVED', by: u1.id, reason: 'again', now: 6 })).toBeNull()
    const m2 = await ctx.memberships.create({ userId: u2.id, businessId: b.id, role: 'STAFF' })
    const promoted = await ctx.memberships.promoteToPrimaryOwner(m2.id, { by: u1.id, reason: 'new', now: 7 })
    expect(promoted).toMatchObject({ role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE' })
    expect((await ctx.memberships.findPrimaryOwner(b.id)).id).toBe(m2.id)
    expect(await ctx.memberships.ownerUserIds()).toContain(u2.id)
  })

  it('Phase 18: user status/password changes bump sessionVersion; list filters by ids and search', async () => {
    const u = await ctx.users.create({ name: 'Searchable Person', email: 'sp@x.test', passwordHash: 'h' })
    const off = await ctx.users.setStatus(u.id, { status: 'DISABLED', reason: 'x', now: 1 })
    expect(off).toMatchObject({ status: 'DISABLED', sessionVersion: 1 })
    const reset = await ctx.users.setPassword(u.id, 'new', { mustChange: true })
    expect(reset).toMatchObject({ mustChangePassword: true, sessionVersion: 2 })
    const found = await ctx.users.list({ ids: [u.id], search: 'searchable', status: 'DISABLED', sort: 'name', order: 'asc', page: 1, pageSize: 5 })
    expect(found.total).toBe(1)
    expect((await ctx.users.update(u.id, { email: null })).email).toBeFalsy()
  })

  it('Phase 19: plan versions are unique, and subscriptions use optimistic updates and effective-status filters', async () => {
    const { planRepository } = await import('../src/modules/plans/plan.repository.js')
    const { subscriptionRepository: subs } = await import('../src/modules/subscriptions/subscription.repository.js')
    const { Plan } = await import('../src/modules/plans/plan.model.js')
    const { Subscription } = await import('../src/modules/subscriptions/subscription.model.js')
    await Promise.all([Plan.syncIndexes(), Subscription.syncIndexes()]) // the unique indexes must exist before testing them
    const base = { code: 'gold', name: 'Gold', priceMinor: 100, interval: 'MONTH', limits: { maxStaff: 2 }, features: { gst: true } }
    const v1 = await planRepository.create({ ...base, version: 1 })
    await expect(planRepository.create({ ...base, version: 1 })).rejects.toThrow()
    await planRepository.create({ ...base, version: 2 })
    expect((await planRepository.latestByCode('gold')).version).toBe(2)
    await planRepository.setStatusForCode('gold', 'RETIRED')
    expect((await planRepository.findById(v1.id)).status).toBe('RETIRED')

    const b = await ctx.businesses.create({ name: 'Sub Biz', slug: 'sub-biz', status: 'ACTIVE' })
    const snap = { planId: v1.id, code: 'gold', version: 1, name: 'Gold', priceMinor: 100, interval: 'MONTH', limits: {}, features: {} }
    const day = 86_400_000
    const now = Date.now()
    const sub = await subs.create({ businessId: b.id, status: 'ACTIVE', planSnapshot: snap, startsAt: new Date(now), expiresAt: new Date(now - day), graceUntil: new Date(now + day) })
    await expect(subs.create({ businessId: b.id, status: 'ACTIVE', planSnapshot: snap, startsAt: new Date(now), expiresAt: new Date(now), graceUntil: new Date(now) })).rejects.toThrow()
    expect((await subs.list({ status: 'EXPIRED', now, page: 1, pageSize: 10 })).items.map((x) => x.id)).toContain(sub.id)
    expect((await subs.list({ status: 'ACTIVE', now, page: 1, pageSize: 10 })).items.map((x) => x.id)).not.toContain(sub.id)
    expect((await subs.findDueForExpiry(now)).map((x) => x.id)).toContain(sub.id)
    expect(await subs.apply(sub.id, { expectedVersion: 5, set: { status: 'SUSPENDED' } })).toBeNull()
    const ok = await subs.apply(sub.id, { expectedVersion: 0, set: { status: 'EXPIRED' }, push: { history: { event: 'auto_expire', at: new Date(now) } } })
    expect(ok).toMatchObject({ status: 'EXPIRED', version: 1 })
    expect(ok.history).toHaveLength(1)
    expect(await ctx.memberships.countActiveStaff(b.id)).toBe(0)
  })

  it('Phase 20: audit reads are filtered, paged and newest first; counts match', async () => {
    const { auditRepository } = await import('../src/modules/audit/audit.repository.js')
    const { businessRepository } = await import('../src/modules/businesses/business.repository.js')
    const { subscriptionRepository: subs } = await import('../src/modules/subscriptions/subscription.repository.js')
    const b = await ctx.businesses.create({ name: 'Aud Biz', slug: 'aud-biz', status: 'ACTIVE' })
    const t = Date.now()
    for (const [i, action] of ['business.update', 'business.status', 'owner.disable'].entries()) {
      await auditRepository.record({ at: new Date(t + i * 1000), action, businessId: b.id, outcome: 'SUCCESS', metadata: { changed: ['x'] } })
    }
    const all = await auditRepository.list({ businessId: b.id, page: 1, pageSize: 2 })
    expect(all.total).toBe(3)
    expect(all.items.map((e) => e.action)).toEqual(['owner.disable', 'business.status'])
    expect((await auditRepository.list({ businessId: b.id, action: 'business.', page: 1, pageSize: 10 })).total).toBe(2)
    expect(Object.keys(auditRepository).sort()).toEqual(['list', 'record'])
    expect((await businessRepository.countByStatus()).ACTIVE).toBeGreaterThanOrEqual(1)
    expect(await subs.count({ status: 'ACTIVE', now: t })).toBeGreaterThanOrEqual(0)
  })

  it('Phase 21: tenant repository isolates two businesses, and counters are atomic per business', async () => {
    const { createTenantRepository, tenantPlugin, TenantScopeError } = await import('../src/lib/tenant.js')
    const { counterRepository } = await import('../src/modules/counters/counter.repository.js')
    const { Counter } = await import('../src/modules/counters/counter.model.js')
    const schema = new mongoose.Schema({ name: String, qty: Number, parentId: mongoose.Schema.Types.ObjectId })
    schema.plugin(tenantPlugin)
    schema.index({ businessId: 1, name: 1 }, { unique: true })
    const Item = mongoose.models.ContractItem ?? mongoose.model('ContractItem', schema)
    await Promise.all([Item.syncIndexes(), Counter.syncIndexes()])
    const repo = createTenantRepository(Item)
    const A = String(new mongoose.Types.ObjectId()); const B = String(new mongoose.Types.ObjectId())
    const a = await repo.create(A, { name: 'bolt', qty: 5 })
    const b = await repo.create(B, { name: 'bolt', qty: 11 }) // same name is fine in another tenant
    await expect(repo.create(A, { name: 'bolt', qty: 1 })).rejects.toThrow() // but not twice in one tenant

    expect(await repo.findById(A, b.id)).toBeNull()
    expect(await repo.update(A, b.id, { qty: 999 })).toBeNull()
    expect(await repo.remove(A, b.id)).toBe(false)
    expect((await repo.findById(B, b.id)).qty).toBe(11)
    expect((await repo.list(A, {})).total).toBe(1)
    expect((await repo.list(A, { filter: { name: { $regex: 'bo', $options: 'i' } } })).items.map((x) => x.id)).toEqual([a.id])
    expect(await repo.count(A, { qty: { $gte: 1 } })).toBe(1)
    expect(await repo.allExist(A, [a.id])).toBe(true)
    expect(await repo.allExist(A, [a.id, b.id])).toBe(false)
    expect(await repo.aggregate(A, [{ $group: { _id: null, qty: { $sum: '$qty' } } }])).toEqual([{ _id: null, qty: 5 }])
    await expect(repo.aggregate(A, [{ $lookup: { from: 'contractitems', localField: 'a', foreignField: 'b', as: 'x' } }])).rejects.toBeInstanceOf(TenantScopeError)
    await expect(Item.find({}).exec()).rejects.toBeInstanceOf(TenantScopeError)
    await expect(Item.updateOne({ businessId: A }, { $set: { businessId: B } }).exec()).rejects.toBeInstanceOf(TenantScopeError)

    const n = await Promise.all(Array.from({ length: 30 }, () => counterRepository.next(A, 'invoice')))
    expect([...n].sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
    expect(await counterRepository.next(B, 'invoice')).toBe(1)
    expect(await counterRepository.next(A, 'receipt')).toBe(1)
  })

  it('stores audit entries', async () => {
    await ctx.audit.record({ at: new Date(), action: 'test', outcome: 'SUCCESS' })
    expect(await ctx.models.AuditLog.countDocuments({ action: 'test' })).toBe(1)
  })
})

describe('memory repositories (same interface)', () => {
  it('create/find round-trip', async () => {
    const r = createMemoryRepos()
    const u = await r.users.create({ name: 'A', email: 'a@x.test', passwordHash: 'h' })
    expect((await r.users.findByIdentifier({ type: 'email', value: 'a@x.test' })).id).toBe(u.id)
  })
})
