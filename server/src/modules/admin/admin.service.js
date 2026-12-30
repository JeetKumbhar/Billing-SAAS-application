import { duplicateKeyField } from '../../lib/dupkey.js'
import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { slugify } from '../../lib/slug.js'
import { generateTempPassword } from '../../lib/tempPassword.js'

const FIELD_LABELS = { slug: 'URL name (slug)', email: 'email address', mobile: 'mobile number' }

// Allowed business status moves. reason: whether the Admin must give one.
const TRANSITIONS = {
  'PENDING>ACTIVE': { reason: false },
  'ACTIVE>SUSPENDED': { reason: true },
  'SUSPENDED>ACTIVE': { reason: false },
  'ACTIVE>PENDING': { reason: true },
  'SUSPENDED>PENDING': { reason: true },
}

export function userDto(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email ?? null,
    mobile: u.mobile ?? null,
    status: u.status,
    disabledAt: u.disabledAt ?? null,
    disabledReason: u.disabledReason ?? null,
    lastLoginAt: u.lastLoginAt ?? null,
    mustChangePassword: !!u.mustChangePassword,
    createdAt: u.createdAt ?? null,
  }
}

export function createAdminService({ users, memberships, businesses, audit, uow, hasher, clock }) {
  const now = () => clock.now()

  const businessDto = (b, owner) => ({
    id: b.id,
    name: b.name,
    slug: b.slug,
    legalName: b.legalName ?? null,
    status: b.status,
    statusReason: b.statusReason ?? null,
    contact: { mobile: b.contact?.mobile ?? null, email: b.contact?.email ?? null },
    address: b.address ?? {},
    timezone: b.timezone,
    currency: b.currency,
    adminNotes: b.adminNotes ?? null,
    primaryOwner: owner ?? null,
    archivedAt: b.archivedAt ?? null,
    createdAt: b.createdAt ?? null,
    updatedAt: b.updatedAt ?? null,
  })

  const record = (actor, ctx, entry, opts) =>
    audit.record(
      { at: new Date(now()), actorUserId: actor.id, actorRole: 'ADMIN', outcome: 'SUCCESS', requestId: ctx?.requestId ?? null, ip: truncateIp(ctx?.ip), metadata: {}, ...entry },
      opts,
    )

  // Turns a unique-index violation into a clear 409 and passes every other error through.
  async function guarded(fn) {
    try {
      return await fn()
    } catch (err) {
      const field = duplicateKeyField(err)
      if (field) {
        const label = FIELD_LABELS[field]
        if (label) throw errors.conflict(`That ${label} is already in use.`, { [field]: 'Already in use.' })
        throw errors.conflict('This change conflicts with existing data. Refresh and try again.')
      }
      throw err
    }
  }

  async function ownerFor(businessRecord) {
    if (!businessRecord.primaryOwnerMembershipId) return null
    const [m] = await memberships.findManyByIds([businessRecord.primaryOwnerMembershipId])
    const [u] = m ? await users.findManyByIds([m.userId]) : []
    return u ? { userId: u.id, name: u.name, email: u.email ?? null, mobile: u.mobile ?? null, status: u.status } : null
  }

  async function loadBusiness(id, opts) {
    const b = await businesses.findById(id, opts)
    if (!b) throw errors.notFound('Business not found.')
    return b
  }

  // Resolves the owner input to a user: an existing person, or a new account with a one-time password.
  async function prepareOwner(input, opts) {
    if (input.userId) {
      const user = await users.findById(input.userId, opts)
      if (!user || user.platformRole === 'ADMIN') throw errors.notFound('User not found.')
      if (user.status !== 'ACTIVE') throw errors.conflict('That user account is disabled.', { userId: 'Disabled account.' })
      return { user, created: false }
    }
    return { user: null, created: true, details: input }
  }

  async function materializeOwner(prepared, passwordHash, actor, opts) {
    if (!prepared.created) return prepared.user
    const { name, email, mobile } = prepared.details
    return users.create({ name, email, mobile, passwordHash, platformRole: 'NONE', status: 'ACTIVE', mustChangePassword: true }, opts)
  }

  async function newPassword(prepared) {
    if (!prepared.created) return { temporaryPassword: undefined, passwordHash: undefined }
    const temporaryPassword = generateTempPassword()
    return { temporaryPassword, passwordHash: await hasher.hash(temporaryPassword) }
  }

  return {
    businessDto,

    async createBusiness({ actor, input, ctx }) {
      const { business: b, owner: ownerIn, status } = input
      const slug = b.slug ?? slugify(b.name)
      if (slug.length < 3) throw errors.validation({ slug: 'Could not make a URL name from this business name. Enter one.' })
      const probe = await prepareOwner(ownerIn)
      const { temporaryPassword, passwordHash } = await newPassword(probe)

      const result = await guarded(() =>
        uow.run(async (session) => {
          const opts = { session }
          const prepared = probe.created ? probe : await prepareOwner(ownerIn, opts)
          const business = await businesses.create(
            {
              name: b.name, slug, legalName: b.legalName ?? null, status,
              contact: { mobile: b.contact?.mobile ?? null, email: b.contact?.email ?? null },
              address: b.address ?? {}, timezone: b.timezone ?? 'Asia/Kolkata', currency: 'INR', adminNotes: b.adminNotes ?? null,
              statusHistory: [{ from: null, to: status, at: new Date(now()), by: actor.id, reason: 'created' }],
            },
            opts,
          )
          const ownerUser = await materializeOwner(prepared, passwordHash, actor, opts)
          const membership = await memberships.create(
            { userId: ownerUser.id, businessId: business.id, role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', joinedAt: new Date(now()), invitedBy: actor.id,
              history: [{ action: 'ownership.granted', at: new Date(now()), by: actor.id, reason: 'business created' }] },
            opts,
          )
          const linked = await businesses.setPrimaryOwner(business.id, { expected: null, membershipId: membership.id }, opts)
          await record(actor, ctx, { action: 'business.create', targetType: 'Business', targetId: business.id, businessId: business.id, metadata: { status, slug } }, opts)
          await record(actor, ctx, { action: prepared.created ? 'owner.create' : 'owner.assign', targetType: 'User', targetId: ownerUser.id, businessId: business.id }, opts)
          return { business: linked, ownerUser }
        }),
      )
      return {
        business: businessDto(result.business, { userId: result.ownerUser.id, name: result.ownerUser.name, email: result.ownerUser.email ?? null, mobile: result.ownerUser.mobile ?? null, status: result.ownerUser.status }),
        owner: userDto(result.ownerUser),
        temporaryPassword,
      }
    },

    async listBusinesses(query) {
      const { items, total } = await businesses.list(query)
      const ownerIds = items.map((b) => b.primaryOwnerMembershipId).filter(Boolean)
      const ms = ownerIds.length ? await memberships.findManyByIds(ownerIds) : []
      const us = ms.length ? await users.findManyByIds(ms.map((m) => m.userId)) : []
      const userById = new Map(us.map((u) => [u.id, u]))
      const memById = new Map(ms.map((m) => [m.id, m]))
      const data = items.map((b) => {
        const u = userById.get(memById.get(b.primaryOwnerMembershipId)?.userId)
        return businessDto(b, u ? { userId: u.id, name: u.name, email: u.email ?? null, mobile: u.mobile ?? null, status: u.status } : null)
      })
      return { data, meta: { page: query.page, pageSize: query.pageSize, total } }
    },

    async getBusiness(id) {
      const b = await loadBusiness(id)
      return businessDto(b, await ownerFor(b))
    },

    async updateBusiness({ actor, id, patch, ctx }) {
      const existing = await loadBusiness(id)
      if (existing.status === 'ARCHIVED') throw errors.conflict('An archived business cannot be edited.')
      const next = { ...patch }
      if (patch.contact) next.contact = { ...(existing.contact ?? {}), ...patch.contact }
      if (patch.address) next.address = { ...(existing.address ?? {}), ...patch.address }
      const updated = await uow.run(async (session) => {
        const row = await businesses.update(id, next, { session })
        await record(actor, ctx, { action: 'business.update', targetType: 'Business', targetId: id, businessId: id, metadata: { changed: Object.keys(patch) } }, { session })
        return row
      })
      return businessDto(updated, await ownerFor(updated))
    },

    async changeBusinessStatus({ actor, id, status, reason, ctx }) {
      const existing = await loadBusiness(id)
      if (existing.status === status) throw errors.conflict(`The business is already ${status.toLowerCase()}.`)
      const rule = TRANSITIONS[`${existing.status}>${status}`]
      if (!rule) throw errors.conflict(`A ${existing.status.toLowerCase()} business cannot be changed to ${status.toLowerCase()}.`, { status: 'Not allowed.' })
      if (rule.reason && !reason) throw errors.validation({ reason: 'A reason is required for this change.' })
      const updated = await uow.run(async (session) => {
        const row = await businesses.transitionStatus(id, { from: existing.status, to: status, reason, by: actor.id, now: now() }, { session })
        if (!row) throw errors.conflict('The business was changed by someone else. Refresh and try again.')
        await record(actor, ctx, { action: 'business.status', targetType: 'Business', targetId: id, businessId: id, reason: reason ?? null, metadata: { from: existing.status, to: status } }, { session })
        return row
      })
      return businessDto(updated, await ownerFor(updated))
    },

    async archiveBusiness({ actor, id, reason, confirmName, ctx }) {
      const existing = await loadBusiness(id)
      if (existing.status === 'ARCHIVED') throw errors.conflict('The business is already archived.')
      if (confirmName.trim().toLowerCase() !== existing.name.trim().toLowerCase()) throw errors.validation({ confirmName: 'The name does not match.' })
      const updated = await uow.run(async (session) => {
        const row = await businesses.transitionStatus(id, { from: existing.status, to: 'ARCHIVED', reason, by: actor.id, now: now() }, { session })
        if (!row) throw errors.conflict('The business was changed by someone else. Refresh and try again.')
        await record(actor, ctx, { action: 'business.archive', targetType: 'Business', targetId: id, businessId: id, reason, metadata: { from: existing.status } }, { session })
        return row
      })
      return businessDto(updated, await ownerFor(updated))
    },

    // Allowed only while the business has no active primary owner. Use transferOwnership otherwise.
    async createOwner({ actor, businessId, owner: ownerIn, ctx }) {
      const probe = await prepareOwner(ownerIn)
      const { temporaryPassword, passwordHash } = await newPassword(probe)
      const result = await guarded(() =>
        uow.run(async (session) => {
          const opts = { session }
          const business = await loadBusiness(businessId, opts)
          if (business.status === 'ARCHIVED') throw errors.conflict('An archived business cannot get a new owner.')
          if (await memberships.findPrimaryOwner(businessId, opts)) {
            throw errors.conflict('This business already has a primary owner. Use "Transfer ownership" to change it.')
          }
          const prepared = probe.created ? probe : await prepareOwner(ownerIn, opts)
          const ownerUser = await materializeOwner(prepared, passwordHash, actor, opts)
          const existingMembership = await memberships.findByUserAndBusiness(ownerUser.id, businessId, opts)
          const membership = existingMembership
            ? await memberships.promoteToPrimaryOwner(existingMembership.id, { by: actor.id, reason: 'owner assigned', now: now() }, opts)
            : await memberships.create({ userId: ownerUser.id, businessId, role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', joinedAt: new Date(now()), invitedBy: actor.id, history: [{ action: 'ownership.granted', at: new Date(now()), by: actor.id, reason: 'owner assigned' }] }, opts)
          const linked = await businesses.setPrimaryOwner(businessId, { expected: business.primaryOwnerMembershipId ?? null, membershipId: membership.id }, opts)
          if (!linked) throw errors.conflict('The business was changed by someone else. Refresh and try again.')
          await record(actor, ctx, { action: prepared.created ? 'owner.create' : 'owner.assign', targetType: 'User', targetId: ownerUser.id, businessId }, opts)
          return { ownerUser, linked }
        }),
      )
      return { owner: userDto(result.ownerUser), business: businessDto(result.linked, { userId: result.ownerUser.id, name: result.ownerUser.name, email: result.ownerUser.email ?? null, mobile: result.ownerUser.mobile ?? null, status: result.ownerUser.status }), temporaryPassword }
    },

    async listOwners(query) {
      const ids = await memberships.ownerUserIds()
      if (ids.length === 0) return { data: [], meta: { page: query.page, pageSize: query.pageSize, total: 0 } }
      const { items, total } = await users.list({ ...query, ids })
      const ms = items.length ? await memberships.findOwnerMembershipsByUsers(items.map((u) => u.id)) : []
      const bs = ms.length ? await businesses.findManyByIds([...new Set(ms.map((m) => m.businessId))]) : []
      const bById = new Map(bs.map((b) => [b.id, b]))
      const data = items.map((u) => ({
        ...userDto(u),
        businesses: ms.filter((m) => m.userId === u.id).map((m) => ({ businessId: m.businessId, businessName: bById.get(m.businessId)?.name ?? null, businessStatus: bById.get(m.businessId)?.status ?? null, isPrimaryOwner: m.isPrimaryOwner, membershipStatus: m.status })),
      }))
      return { data, meta: { page: query.page, pageSize: query.pageSize, total } }
    },

    async getOwner(userId) {
      const user = await users.findById(userId)
      const ms = user && user.platformRole !== 'ADMIN' ? await memberships.findOwnerMembershipsByUsers([userId]) : []
      if (!user || ms.length === 0) throw errors.notFound('Owner not found.')
      const bs = await businesses.findManyByIds([...new Set(ms.map((m) => m.businessId))])
      const bById = new Map(bs.map((b) => [b.id, b]))
      return {
        ...userDto(user),
        businesses: ms.map((m) => ({ businessId: m.businessId, businessName: bById.get(m.businessId)?.name ?? null, businessStatus: bById.get(m.businessId)?.status ?? null, isPrimaryOwner: m.isPrimaryOwner, membershipStatus: m.status })),
      }
    },

    async updateOwner({ actor, userId, patch, ctx }) {
      const owner = await this.getOwner(userId)
      const next = {}
      if (patch.name !== undefined) next.name = patch.name
      for (const f of ['email', 'mobile']) if (patch[f] !== undefined) next[f] = patch[f]
      const email = 'email' in next ? next.email : owner.email
      const mobile = 'mobile' in next ? next.mobile : owner.mobile
      if (!email && !mobile) throw errors.validation({ email: 'An email or mobile number is required.' })
      // Setting a field to null removes it. (undefined would be ignored by $set, so use null explicitly.)
      await guarded(() =>
        uow.run(async (session) => {
          await users.update(userId, next, { session })
          await record(actor, ctx, { action: 'owner.update', targetType: 'User', targetId: userId, metadata: { changed: Object.keys(patch) } }, { session })
        }),
      )
      return this.getOwner(userId)
    },

    async setOwnerStatus({ actor, userId, status, reason, ctx }) {
      const owner = await this.getOwner(userId)
      if (owner.status === status) throw errors.conflict(`The account is already ${status.toLowerCase()}.`)
      if (status === 'DISABLED' && !reason) throw errors.validation({ reason: 'A reason is required to disable an account.' })
      await uow.run(async (session) => {
        await users.setStatus(userId, { status, reason, now: now() }, { session })
        await record(actor, ctx, { action: status === 'DISABLED' ? 'owner.disable' : 'owner.enable', targetType: 'User', targetId: userId, reason: reason ?? null }, { session })
      })
      return this.getOwner(userId)
    },

    // Admin-assisted reset: a new one-time password is shown once and must be changed at the next sign-in.
    async resetOwnerPassword({ actor, userId, ctx }) {
      await this.getOwner(userId)
      const temporaryPassword = generateTempPassword()
      const passwordHash = await hasher.hash(temporaryPassword)
      await uow.run(async (session) => {
        await users.setPassword(userId, passwordHash, { mustChange: true }, { session })
        await record(actor, ctx, { action: 'owner.reset_password', targetType: 'User', targetId: userId }, { session })
      })
      return { temporaryPassword }
    },

    async transferOwnership({ actor, businessId, input, ctx }) {
      const { newOwner, reason, confirmBusinessName, previousOwnerAction, currentOwnerUserId } = input
      const peek = await loadBusiness(businessId)
      if (confirmBusinessName.trim().toLowerCase() !== peek.name.trim().toLowerCase()) throw errors.validation({ confirmBusinessName: 'The name does not match.' })
      const probe = await prepareOwner(newOwner)
      const { temporaryPassword, passwordHash } = await newPassword(probe)

      const result = await guarded(() =>
        uow.run(async (session) => {
          const opts = { session }
          const business = await loadBusiness(businessId, opts)
          if (business.status === 'ARCHIVED') throw errors.conflict('An archived business cannot change owner.')
          const current = await memberships.findPrimaryOwner(businessId, opts)
          if (!current) throw errors.conflict('This business has no primary owner. Use "Create owner" instead.')

          if (current.userId !== currentOwnerUserId) throw errors.conflict('Ownership was changed by someone else. Refresh and try again.')
          const prepared = probe.created ? probe : await prepareOwner(newOwner, opts)
          if (!prepared.created && prepared.user.id === current.userId) throw errors.conflict('That person is already the primary owner.')

          // End the old primary ownership first; this fails if another transfer got there first.
          const demoted = await memberships.demotePrimaryOwner(current.id, { to: previousOwnerAction === 'REMOVE' ? 'REMOVED' : 'STAFF', by: actor.id, reason, now: now() }, opts)
          if (!demoted) throw errors.conflict('Ownership was changed by someone else. Refresh and try again.')

          const nextUser = await materializeOwner(prepared, passwordHash, actor, opts)
          const existing = await memberships.findByUserAndBusiness(nextUser.id, businessId, opts)
          const granted = existing
            ? await memberships.promoteToPrimaryOwner(existing.id, { by: actor.id, reason, now: now() }, opts)
            : await memberships.create({ userId: nextUser.id, businessId, role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', joinedAt: new Date(now()), invitedBy: actor.id, history: [{ action: 'ownership.granted', at: new Date(now()), by: actor.id, reason }] }, opts)

          const linked = await businesses.setPrimaryOwner(businessId, { expected: current.id, membershipId: granted.id }, opts)
          if (!linked) throw errors.conflict('Ownership was changed by someone else. Refresh and try again.')

          // Both people are signed out so the change takes effect everywhere.
          await users.bumpSessionVersion(current.userId, opts)
          if (!prepared.created) await users.bumpSessionVersion(nextUser.id, opts)
          await record(actor, ctx, { action: 'owner.transfer', targetType: 'Business', targetId: businessId, businessId, reason, metadata: { fromUserId: current.userId, toUserId: nextUser.id, previousOwnerAction, newAccountCreated: prepared.created } }, opts)
          return { linked, nextUser }
        }),
      )
      return {
        business: businessDto(result.linked, { userId: result.nextUser.id, name: result.nextUser.name, email: result.nextUser.email ?? null, mobile: result.nextUser.mobile ?? null, status: result.nextUser.status }),
        owner: userDto(result.nextUser),
        temporaryPassword,
      }
    },
  }
}
