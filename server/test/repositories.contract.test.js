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
