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

  it('Phase 22: categories, products and image bookkeeping behave on real MongoDB', async () => {
    const { categoryRepository: cats } = await import('../src/modules/catalogue/category.repository.js')
    const { productRepository: prods } = await import('../src/modules/catalogue/product.repository.js')
    const { imageIntentRepository: intents, imageCleanupRepository: cleanup } = await import('../src/modules/images/images.repository.js')
    const { Category } = await import('../src/modules/catalogue/category.model.js')
    const { Product } = await import('../src/modules/catalogue/product.model.js')
    const { ImageUploadIntent } = await import('../src/modules/images/imageIntent.model.js')
    const { ImageCleanup } = await import('../src/modules/images/imageCleanup.model.js')
    await Promise.all([Category.syncIndexes(), Product.syncIndexes(), ImageUploadIntent.syncIndexes(), ImageCleanup.syncIndexes()])
    const A = String(new mongoose.Types.ObjectId()); const B = String(new mongoose.Types.ObjectId())

    const c1 = await cats.create(A, { name: 'Cement', nameKey: 'cement' })
    const c2 = await cats.create(A, { name: 'Steel', nameKey: 'steel' })
    const cb = await cats.create(B, { name: 'Cement', nameKey: 'cement' }) // same name, other business
    await expect(cats.create(A, { name: 'CEMENT', nameKey: 'cement' })).rejects.toMatchObject({ code: 11000 })
    expect(await cats.findById(A, cb.id)).toBeNull()
    expect((await cats.update(A, c2.id, { name: 'Steel2', nameKey: 'steel2' })).name).toBe('Steel2')
    await expect(cats.update(A, c2.id, { name: 'Cement', nameKey: 'cement' })).rejects.toMatchObject({ code: 11000 })
    expect((await cats.listAll(A)).map((c) => c.nameKey)).toEqual(['cement', 'steel2'])

    const base = { categoryId: c1.id, unit: 'Bag', sellingRatePaise: 100 }
    const p = await prods.create(A, { ...base, name: 'Grey Cement', nameKey: 'grey cement' })
    expect(p).toMatchObject({ gstRateBp: null, hsn: null, version: 0, active: true, stock: { qtyMilli: 0, lowStockMilli: 0 }, image: null })
    await expect(prods.create(A, { ...base, name: 'GREY cement', nameKey: 'grey cement' })).rejects.toMatchObject({ code: 11000 })
    await prods.create(B, { categoryId: cb.id, unit: 'Bag', sellingRatePaise: 1, name: 'Grey Cement', nameKey: 'grey cement' })
    const zero = await prods.create(A, { ...base, name: 'Exempt', nameKey: 'exempt', gstRateBp: 0, hsn: '2523' })
    expect(zero.gstRateBp).toBe(0)

    expect((await prods.list(A, { search: 'cem' })).items.map((x) => x.id)).toEqual([p.id])
    expect((await prods.list(A, { search: '.*' })).total).toBe(0)
    expect((await prods.list(A, { categoryId: c1.id, active: true, pageSize: 1 })).total).toBe(2)
    expect(await prods.findById(A, 'not-an-id')).toBeNull()
    expect(await prods.countsByCategory(A)).toEqual({ [c1.id]: 2 })

    const u1 = await prods.updateVersioned(A, p.id, 0, { unit: 'Kg' })
    expect(u1).toMatchObject({ unit: 'Kg', version: 1, gstRateBp: null })
    expect(await prods.updateVersioned(A, p.id, 0, { unit: 'Ton' })).toBeNull() // stale version
    expect(await prods.updateVersioned(B, p.id, 1, { unit: 'Ton' })).toBeNull() // other business
    await expect(prods.updateVersioned(A, p.id, 1, { nameKey: 'exempt' })).rejects.toMatchObject({ code: 11000 })
    expect(await prods.reassignCategory(A, c1.id, c2.id)).toBe(2)
    expect(await prods.countByCategory(A, c2.id)).toBe(2)

    const img = { publicId: 'businesses/x/products/y/abc', secureUrl: 'https://res.cloudinary.com/d/image/upload/v1/abc.jpg', format: 'jpg', bytes: 1000, width: 10, height: 10, version: 1, alt: null, uploadedAt: new Date() }
    expect((await prods.setImage(A, p.id, { expectedPublicId: undefined, image: img })).image.bytes).toBe(1000)
    expect(await prods.setImage(A, p.id, { expectedPublicId: undefined, image: img })).toBeNull() // compare-and-set: already has one
    expect(await prods.imageBytes(A)).toBe(1000)
    expect(await prods.imageBytes(B)).toBe(0)
    expect(await prods.clearImage(A, p.id, { expectedPublicId: 'wrong' })).toBeNull()
    expect((await prods.clearImage(A, p.id, { expectedPublicId: img.publicId })).image).toBeNull()
    expect(await prods.remove(B, p.id)).toBe(false)
    expect(await prods.remove(A, p.id)).toBe(true)

    const soon = new Date(Date.now() - 1000)
    const intent = await intents.create(A, { productId: p.id, publicId: 'f/1', folder: 'f', expiresAt: soon, createdBy: String(new mongoose.Types.ObjectId()) })
    await expect(intents.create(A, { productId: p.id, publicId: 'f/1', folder: 'f', expiresAt: soon, createdBy: intent.createdBy })).rejects.toMatchObject({ code: 11000 })
    expect(await intents.findByPublicId(B, p.id, 'f/1')).toBeNull()
    expect((await intents.findByPublicId(A, p.id, 'f/1')).status).toBe('PENDING')
    expect(await intents.setStatus(A, intent.id, 'USED', 'FAILED')).toBeNull() // wrong current status
    expect((await intents.expireDue(Date.now())).map((i) => i.id)).toEqual([intent.id])
    expect(await intents.expireDue(Date.now())).toEqual([])

    await cleanup.enqueue(A, 'f/1', 'ABANDONED', Date.now())
    await cleanup.enqueue(A, 'f/1', 'REMOVED', Date.now()) // idempotent
    const due = await cleanup.due(Date.now())
    expect(due.filter((j) => j.publicId === 'f/1')).toHaveLength(1)
    await cleanup.markRetry(due[0].id, { error: 'x', nextAttemptAt: Date.now() + 60_000, failed: false })
    expect((await cleanup.due(Date.now())).filter((j) => j.publicId === 'f/1')).toHaveLength(0)
    await cleanup.markDone(due[0].id)
  })

  it('stores audit entries', async () => {
    await ctx.audit.record({ at: new Date(), action: 'test', outcome: 'SUCCESS' })
    expect(await ctx.models.AuditLog.countDocuments({ action: 'test' })).toBe(1)
  })

  it('Phase 23: stock ledger never oversells, rolls back whole bills, and history is append-only on real MongoDB', async () => {
    const { productRepository: prods } = await import('../src/modules/catalogue/product.repository.js')
    const { stockMovementRepository: moves } = await import('../src/modules/inventory/stock.repository.js')
    const { createStockLedger } = await import('../src/modules/inventory/stock.ledger.js')
    const { mongoUnitOfWork: uow } = await import('../src/db/uow.js')
    const { Product } = await import('../src/modules/catalogue/product.model.js')
    const { StockMovement } = await import('../src/modules/inventory/stockMovement.model.js')
    await Promise.all([Product.syncIndexes(), StockMovement.syncIndexes()])
    const A = String(new mongoose.Types.ObjectId()); const B = String(new mongoose.Types.ObjectId())
    const cat = String(new mongoose.Types.ObjectId())
    const mk = (b, name) => prods.create(b, { categoryId: cat, name, nameKey: name.toLowerCase(), unit: 'Bag', sellingRatePaise: 100 })
    const ledger = createStockLedger({ products: prods, stockMovements: moves, clock: { now: () => Date.now() } })
    const scope = (b, allowNegativeStock = false) => ({ businessId: b, actorUserId: null, inventory: { active: true, allowNegativeStock } })
    const stock = async (b, id) => (await prods.findById(b, id)).stock.qtyMilli

    const p = await mk(A, 'Cement'); const other = await mk(B, 'Cement')
    await uow.run((session) => ledger.move(scope(A), { productId: p.id, deltaMilli: 5000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 'seed', requestHash: 'h' }, { session }))
    expect(await stock(A, p.id)).toBe(5000)

    // 10 bills race for 5 units: exactly 5 win, the rest get INSUFFICIENT_STOCK, and stock ends at exactly 0.
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => uow.run((session) => ledger.deductForBill(scope(A), `bill${i}`, [{ productId: p.id, lineNo: 1, qtyMilli: 1000 }], { session }))))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
    expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'INSUFFICIENT_STOCK')).toBe(true)
    expect(await stock(A, p.id)).toBe(0)
    const won = results.findIndex((r) => r.status === 'fulfilled') // which bills won is up to the database, so pick one that did
    const sums = await moves.sumsByProduct(A)
    expect(sums[p.id]).toEqual({ totalMilli: 0, movements: 6 }) // reconciliation: stock == sum of movements

    // A second line that cannot be served rolls back the first line too.
    await uow.run((session) => ledger.move(scope(A), { productId: p.id, deltaMilli: 3000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 'seed2' }, { session }))
    const q = await mk(A, 'Steel')
    await expect(uow.run((session) => ledger.deductForBill(scope(A), 'billR', [{ productId: p.id, lineNo: 1, qtyMilli: 1000 }, { productId: q.id, lineNo: 2, qtyMilli: 1000 }], { session }))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    expect(await stock(A, p.id)).toBe(3000)
    expect((await moves.findByRef(A, 'BILL', 'billR', 'SALE'))).toEqual([])

    // A duplicate opKey is rejected, and nothing is taken from stock.
    await expect(uow.run((session) => ledger.deductForBill(scope(A), `bill${won}`, [{ productId: p.id, lineNo: 1, qtyMilli: 1000 }], { session }))).rejects.toMatchObject({ code: 11000 })
    expect(await stock(A, p.id)).toBe(3000)

    // Void puts the stock back exactly once.
    await uow.run((session) => ledger.deductForBill(scope(A), 'billV', [{ productId: p.id, lineNo: 1, qtyMilli: 2000 }], { session }))
    expect(await uow.run((session) => ledger.returnForBill(scope(A), 'billV', { session }))).toHaveLength(1)
    expect(await uow.run((session) => ledger.returnForBill(scope(A), 'billV', { session }))).toEqual([])
    expect(await stock(A, p.id)).toBe(3000)

    // Negative stock only when allowed.
    await uow.run((session) => ledger.deductForBill(scope(A, true), 'billN', [{ productId: p.id, lineNo: 1, qtyMilli: 4000 }], { session }))
    expect(await stock(A, p.id)).toBe(-1000)

    // Another business can never move this product's stock.
    expect(await prods.incStock(B, p.id, 1000)).toBeNull()
    expect(await stock(B, other.id)).toBe(0)
    await expect(uow.run((session) => ledger.move(scope(B), { productId: p.id, deltaMilli: 1000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 'x' }, { session }))).rejects.toMatchObject({ status: 404 })

    // Reads: newest first, filters, and per-business.
    const page = await moves.list(A, { productId: p.id, pageSize: 3 })
    expect(page.total).toBeGreaterThan(5)
    expect(page.items).toHaveLength(3)
    expect((await moves.list(A, { type: 'VOID_RETURN' })).total).toBe(1)
    expect((await moves.list(B, {})).total).toBe(0)
    expect(await moves.list(A, { productId: 'not-an-id' })).toEqual({ items: [], total: 0 })
    expect(await moves.findByOpKey(B, 'seed')).toBeNull()

    // History cannot be edited or deleted, and unscoped access is refused.
    const one = await moves.findByOpKey(A, 'seed')
    await expect(StockMovement.updateOne({ businessId: A, _id: one.id }, { $set: { deltaMilli: 1 } })).rejects.toThrow(/append-only/)
    await expect(StockMovement.deleteMany({ businessId: A })).rejects.toThrow(/append-only/)
    await expect(StockMovement.find({})).rejects.toThrow(/businessId/)

    // Low-stock settings and the active-products stock list.
    await prods.setLowStock(A, p.id, 9000)
    expect((await prods.stockRows(A)).find((r) => r.id === p.id)).toMatchObject({ qtyMilli: -1000, lowStockMilli: 9000, name: 'Cement' })
    expect((await prods.stockRows(B)).map((r) => r.id)).toEqual([other.id])

    // The business inventory settings default to OFF and can be changed as one object.
    const biz = await ctx.businesses.create({ name: 'Inv Co', slug: 'inv-co' })
    expect(biz.inventory).toMatchObject({ enabled: false, allowNegativeStock: false, lowStockDefaultMilli: 0 })
    const changed = await ctx.businesses.update(biz.id, { inventory: { enabled: true, allowNegativeStock: false, lowStockDefaultMilli: 2000 } })
    expect(changed.inventory).toMatchObject({ enabled: true, lowStockDefaultMilli: 2000 })
  })

  it('Phase 24: customers are unique per mobile per business, tenant-scoped, and a failed bill leaves no customer behind', async () => {
    const { customerRepository: repo } = await import('../src/modules/customers/customer.repository.js')
    const { Customer } = await import('../src/modules/customers/customer.model.js')
    const { mongoUnitOfWork: uow } = await import('../src/db/uow.js')
    await Customer.syncIndexes()
    const A = String(new mongoose.Types.ObjectId()); const B = String(new mongoose.Types.ObjectId())
    const mk = (b, name, mobile, extra = {}) => repo.create(b, { name, nameKey: name.toLowerCase(), mobile, ...extra })

    const a1 = await mk(A, 'Anil Traders', '9000011111', { gstin: '27ABCDE1234F1Z5', stateCode: '27' })
    await expect(mk(A, 'Someone Else', '9000011111')).rejects.toMatchObject({ code: 11000 }) // unique (businessId, mobile)
    const b1 = await mk(B, 'Anil Traders', '9000011111') // the same number in another business is fine
    expect(b1.id).not.toBe(a1.id)
    await mk(A, 'Bharat Hardware', '9000022222'); await mk(A, 'Bharat Hardware', '9000033333') // same name, different mobile

    // Tenant scope on every read and write.
    expect(await repo.findById(B, a1.id)).toBeNull()
    expect((await repo.findByMobile(B, '9000022222'))).toBeNull()
    expect((await repo.list(B, {})).total).toBe(1)
    expect(await repo.updateVersioned(B, a1.id, 0, { name: 'HACK' })).toBeNull()
    expect(await repo.setStatus(B, a1.id, false)).toBeNull()
    expect((await repo.findById(A, a1.id)).name).toBe('Anil Traders')

    // Search, filters, lookup helpers (regex, $ne null and sort all cast correctly under sanitizeFilter).
    expect((await repo.list(A, { search: 'hard' })).items.map((c) => c.name)).toEqual(['Bharat Hardware', 'Bharat Hardware'])
    expect((await repo.list(A, { search: '000022' })).total).toBe(1)
    expect((await repo.list(A, { search: '.*' })).total).toBe(0)
    expect((await repo.list(A, { hasGstin: true })).total).toBe(1)
    expect((await repo.list(A, { hasGstin: false })).total).toBe(2)
    expect((await repo.list(A, { stateCode: '27' })).total).toBe(1)
    expect((await repo.list(A, { sort: 'recent', pageSize: 1 })).items[0].mobile).toBe('9000033333')
    expect((await repo.findByNameKey(A, 'bharat hardware')).length).toBe(2)
    expect((await repo.suggest(A, { search: 'anil' })).length).toBe(1)

    // Versioned update and status.
    expect((await repo.updateVersioned(A, a1.id, 0, { name: 'Anil Co', nameKey: 'anil co' })).version).toBe(1)
    expect(await repo.updateVersioned(A, a1.id, 0, { name: 'stale' })).toBeNull()
    expect((await repo.setStatus(A, a1.id, false)).active).toBe(false)
    expect((await repo.findByNameKey(A, 'anil co')).length).toBe(0) // inactive customers are not lookup candidates

    // A customer created inside a transaction disappears when the transaction fails, and stays when it succeeds.
    await expect(uow.run(async (session) => { await repo.create(A, { name: 'Draft Two', nameKey: 'draft two', mobile: '9000066666' }, { session }); throw new Error('bill failed') })).rejects.toThrow('bill failed')
    expect(await repo.findByMobile(A, '9000066666')).toBeNull()
    await uow.run((session) => repo.create(A, { name: 'Draft Three', nameKey: 'draft three', mobile: '9000077777' }, { session }))
    expect((await repo.findByMobile(A, '9000077777')).name).toBe('Draft Three')
  })

  it('Phase 25: bill numbers are unique and gap-free under races, a failed bill rolls everything back, and void/aggregations behave on real MongoDB', async () => {
    const { billRepository: bills } = await import('../src/modules/bills/bill.repository.js')
    const { Bill } = await import('../src/modules/bills/bill.model.js')
    const { customerRepository: custs } = await import('../src/modules/customers/customer.repository.js')
    const { Customer } = await import('../src/modules/customers/customer.model.js')
    const { productRepository: prods } = await import('../src/modules/catalogue/product.repository.js')
    const { stockMovementRepository: moves } = await import('../src/modules/inventory/stock.repository.js')
    const { createStockLedger } = await import('../src/modules/inventory/stock.ledger.js')
    const { counterRepository: counters } = await import('../src/modules/counters/counter.repository.js')
    const { mongoUnitOfWork: uow } = await import('../src/db/uow.js')
    await Bill.syncIndexes(); await Customer.syncIndexes()
    const oid = () => String(new mongoose.Types.ObjectId())
    const A = oid(); const B = oid(); const cat = oid(); const cust = oid(); const prod = oid()
    const ledger = createStockLedger({ products: prods, stockMovements: moves, clock: { now: () => Date.now() } })
    const scope = { businessId: A, actorUserId: null, inventory: { active: true, allowNegativeStock: false } }

    const line = (productId, name = 'Cement') => ({ lineNo: 1, productId, nameSnapshot: name, unitSnapshot: 'Bag', qtyMilli: 1000, defaultRatePaise: 1000, appliedRatePaise: 1000, taxablePaise: 1000, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0, lineTotalPaise: 1000 })
    const data = (over = {}) => ({
      number: 'INV-1', numberSeq: 1, series: 'INV', date: '2027-01-02', invoiceType: 'NON_GST', customerId: cust,
      customerSnapshot: { name: 'Anil' }, sellerSnapshot: { name: 'Demo' }, placeOfSupply: null, supplyType: null,
      items: [line(prod)], itemCount: 1, taxSummary: [], subtotalPaise: 1000, taxTotalPaise: 0, totalPaise: 1000,
      roundingRule: 'LINE_HALF_UP_ODD_PAISA_TO_SGST_v1', paidPaise: 0, duePaise: 1000, ...over,
    })
    // Allocate the next number inside the caller's transaction, like the real service does.
    const issue = (businessId, extra = {}, fail = false) => uow.run(async (session) => {
      const seq = await counters.next(businessId, 'invoice:INV', { session })
      const b = await bills.create(businessId, data({ number: `INV-${seq}`, numberSeq: seq, ...extra }), { session })
      if (fail) throw new Error('later step failed')
      return b
    })

    // 1. 15 parallel creations: every number is unique, and the sequence has no gaps.
    const made = await Promise.all(Array.from({ length: 15 }, () => issue(A)))
    expect(new Set(made.map((b) => b.number)).size).toBe(15)
    expect(made.map((b) => b.numberSeq).sort((x, y) => x - y)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
    // Numbers are per business.
    expect((await issue(B)).numberSeq).toBe(1)

    // 2. A failed bill consumes no number (the counter rolls back too) and leaves no row.
    await expect(issue(A, {}, true)).rejects.toThrow('later step failed')
    expect((await issue(A)).numberSeq).toBe(16)
    expect((await bills.list(A, {})).total).toBe(16)

    // 3. Unique keys: duplicate number, duplicate series+seq, duplicate idempotency key (only within one business).
    await expect(bills.create(A, data({ number: 'INV-1', numberSeq: 99 }))).rejects.toMatchObject({ code: 11000 })
    await expect(bills.create(A, data({ number: 'INV-X', numberSeq: 1 }))).rejects.toMatchObject({ code: 11000 })
    await bills.create(A, data({ number: 'INV-K1', numberSeq: 101, idempotencyKey: 'k-1', requestHash: 'h' }))
    await expect(bills.create(A, data({ number: 'INV-K2', numberSeq: 102, idempotencyKey: 'k-1' }))).rejects.toMatchObject({ code: 11000 })
    await bills.create(B, data({ number: 'INV-K1', numberSeq: 101, idempotencyKey: 'k-1' }))
    expect((await bills.findByIdempotencyKey(A, 'k-1')).number).toBe('INV-K1')
    expect(await bills.findByIdempotencyKey(oid(), 'k-1')).toBeNull()

    // 4. A whole bill (customer + counter + stock + bill) rolls back together when the last step fails.
    const p = await prods.create(A, { categoryId: cat, name: 'Rollback Item', nameKey: 'rollback item', unit: 'Bag', sellingRatePaise: 100 })
    await uow.run((session) => ledger.move(scope, { productId: p.id, deltaMilli: 5000, type: 'STOCK_IN', refType: 'MANUAL', opKey: 'p25-seed' }, { session }))
    const before = (await counters.next(A, 'invoice:INV')) // peek by consuming; compare after
    await expect(uow.run(async (session) => {
      await custs.create(A, { name: 'Ghost', nameKey: 'ghost', mobile: '9000099999' }, { session })
      const seq = await counters.next(A, 'invoice:INV', { session })
      await ledger.deductForBill(scope, 'ghost-bill', [{ productId: p.id, lineNo: 1, qtyMilli: 2000 }], { session })
      await bills.create(A, data({ number: `INV-${seq}`, numberSeq: seq, items: [line(p.id)] }), { session })
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(await custs.findByMobile(A, '9000099999')).toBeNull()
    expect((await prods.findById(A, p.id)).stock.qtyMilli).toBe(5000)
    expect(await counters.next(A, 'invoice:INV')).toBe(before + 1) // only our own two peeks moved it

    // 5. void: conditional on FINAL and unpaid, applies once, and the repository itself refuses a paid bill.
    const unpaid = await issue(A)
    const paid = await issue(A, { paidPaise: 400, duePaise: 600, paymentStatus: 'PARTIAL' })
    const at = new Date(); const by = oid()
    expect(await bills.markVoid(A, paid.id, { by, reason: 'x', at })).toBeNull() // paid: untouched
    expect((await bills.findById(A, paid.id)).status).toBe('FINAL')
    expect(await bills.markVoid(B, unpaid.id, { by, reason: 'x', at })).toBeNull() // other business
    const voided = await bills.markVoid(A, unpaid.id, { by, reason: 'Wrong customer', at })
    expect(voided).toMatchObject({ status: 'VOID', voidReason: 'Wrong customer', version: 1 })
    expect(await bills.markVoid(A, unpaid.id, { by, reason: 'again', at })).toBeNull() // only once
    expect(await bills.markVoid(A, 'not-an-id', { by, reason: 'x', at })).toBeNull()

    // 6. Reads: search and filters cast correctly under sanitizeFilter; list rows leave out the lines; tenant scope.
    const row = (await bills.list(A, { pageSize: 1 })).items[0]
    expect(row.items).toBeUndefined()
    expect((await bills.findById(A, paid.id)).items).toHaveLength(1)
    expect((await bills.list(A, { search: 'anil' })).total).toBeGreaterThan(0)
    expect((await bills.list(A, { search: '.*' })).total).toBe(0) // regex characters are literal
    expect((await bills.list(A, { search: 'INV-K1' })).total).toBe(1)
    expect((await bills.list(B, { search: 'Anil' })).total).toBe(2)
    expect(await bills.findById(B, paid.id)).toBeNull()

    // 7. Aggregations: frequently-sold counts distinct FINAL bills; customer totals ignore void bills.
    const since = Date.now() - 86_400_000
    const counts = await bills.productBillCounts(A, { since })
    expect(counts.find((c) => c.productId === prod).billCount).toBe(await Bill.countDocuments({ businessId: A, status: 'FINAL', 'items.productId': prod }))
    expect((await bills.productBillCounts(B, { since })).find((c) => c.productId === prod).billCount).toBe(2)
    const totals = await bills.customerTotals(A, cust)
    expect(totals.totalBilledPaise).toBe(1000 * totals.billCount)
    expect(totals.paidPaise).toBe(400)
    expect(await bills.customerTotals(A, oid())).toEqual({ billCount: 0, totalBilledPaise: 0, paidPaise: 0 })
    expect(await bills.existsWithProduct(A, prod)).toBe(true)
    expect(await bills.existsWithProduct(B, oid())).toBe(false)
    expect(await bills.countSince(A, new Date(since))).toBeGreaterThanOrEqual(19) // void bills still count towards the monthly limit

    // 8. Immutability and no deletion.
    await Bill.updateOne({ businessId: A, _id: paid.id }, { $set: { totalPaise: 1, number: 'HACK' } })
    const kept = await bills.findById(A, paid.id)
    expect(kept.totalPaise).toBe(1000)
    expect(kept.number).toBe(paid.number)
    await expect(Bill.deleteMany({ businessId: A })).rejects.toThrow(/cannot be deleted/)
    await expect(Bill.deleteOne({ businessId: A, _id: paid.id })).rejects.toThrow(/cannot be deleted/)
    await expect(Bill.find({})).rejects.toThrow(/businessId/)
  })
})

describe('memory repositories (same interface)', () => {
  it('create/find round-trip', async () => {
    const r = createMemoryRepos()
    const u = await r.users.create({ name: 'A', email: 'a@x.test', passwordHash: 'h' })
    expect((await r.users.findByIdentifier({ type: 'email', value: 'a@x.test' })).id).toBe(u.id)
  })
})
