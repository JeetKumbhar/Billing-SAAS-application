import { errors } from '../../lib/errors.js'
import { maskIdentifier, normalizeIdentifier, truncateIp } from '../../lib/identity.js'

export function createAuthService({ users, memberships, businesses, audit, hasher, clock, config, logger }) {
  const sec = config.security
  // A hash to verify against when the account does not exist, so response time does not reveal which accounts exist.
  const dummyHash = hasher.hash('timing-equalizer-not-a-real-password')

  async function record(entry, ctx) {
    try {
      await audit.record({ at: new Date(clock.now()), requestId: ctx?.requestId ?? null, ip: truncateIp(ctx?.ip), outcome: 'SUCCESS', ...entry })
    } catch (err) {
      logger.error({ err }, 'audit write failed')
    }
  }

  function passwordProblem(password, { identifiers = [], current } = {}) {
    if (typeof password !== 'string' || password.trim().length === 0) return 'Enter a new password.'
    if (password.length < sec.minPasswordLength) return `Use at least ${sec.minPasswordLength} characters.`
    if (password.length > 128) return 'Password is too long.'
    if (identifiers.some((id) => id && password.toLowerCase() === String(id).toLowerCase())) return 'Do not use your email or mobile number as your password.'
    if (current !== undefined && password === current) return 'Choose a password you have not used just now.'
    return null
  }

  // Active memberships whose business is currently ACTIVE.
  async function selectableMemberships(userId) {
    const list = await memberships.findActiveByUser(userId)
    if (list.length === 0) return []
    const found = await businesses.findManyByIds(list.map((m) => m.businessId))
    const byId = new Map(found.map((b) => [b.id, b]))
    return list
      .filter((m) => byId.get(m.businessId)?.status === 'ACTIVE')
      .map((m) => ({ membershipId: m.id, businessId: m.businessId, businessName: byId.get(m.businessId).name, role: m.role }))
  }

  return {
    passwordProblem,
    selectableMemberships,

    // kind: 'business' | 'admin'. Throws on any failure; the message never says which part was wrong.
    async login({ identifier, password, kind, ctx }) {
      const id = normalizeIdentifier(identifier)
      const user = id ? await users.findByIdentifier(id) : null
      const now = clock.now()
      const masked = id ? maskIdentifier(id) : 'invalid-format'

      if (user?.lockedUntil && new Date(user.lockedUntil).getTime() > now) {
        await record({ action: 'auth.login', actorUserId: user.id, outcome: 'DENIED', reason: 'locked', metadata: { identifier: masked, kind } }, ctx)
        throw errors.locked()
      }

      const ok = await hasher.verify(user?.passwordHash ?? (await dummyHash), password)
      if (!user || !ok) {
        if (user) {
          const after = await users.registerFailedLogin(user.id, { now, max: sec.maxFailedLogins, lockMs: sec.lockMs })
          if (after.lockedUntil && new Date(after.lockedUntil).getTime() > now) {
            await record({ action: 'auth.lockout', actorUserId: user.id, outcome: 'DENIED', metadata: { identifier: masked, kind } }, ctx)
          }
        }
        await record({ action: 'auth.login', actorUserId: user?.id ?? null, outcome: 'FAILED', metadata: { identifier: masked, kind } }, ctx)
        throw errors.invalidCredentials()
      }

      const roleMatches = kind === 'admin' ? user.platformRole === 'ADMIN' : user.platformRole !== 'ADMIN'
      if (!roleMatches) {
        await record({ action: 'auth.login', actorUserId: user.id, outcome: 'DENIED', reason: 'wrong-portal', metadata: { identifier: masked, kind } }, ctx)
        throw errors.invalidCredentials()
      }
      if (user.status !== 'ACTIVE') {
        await record({ action: 'auth.login', actorUserId: user.id, outcome: 'DENIED', reason: 'disabled', metadata: { identifier: masked, kind } }, ctx)
        throw errors.disabled()
      }

      let selectable = []
      if (kind === 'business') {
        selectable = await selectableMemberships(user.id)
        if (selectable.length === 0) {
          await record({ action: 'auth.login', actorUserId: user.id, outcome: 'DENIED', reason: 'no-active-business', metadata: { identifier: masked, kind } }, ctx)
          throw errors.noBusiness()
        }
      }

      const fresh = await users.markLoginSuccess(user.id, now)
      await record({ action: 'auth.login', actorUserId: user.id, actorRole: kind === 'admin' ? 'ADMIN' : null, metadata: { identifier: masked, kind } }, ctx)
      return { user: fresh ?? user, selectable }
    },

    async chooseMembership({ userId, membershipId, ctx }) {
      const membership = await memberships.findById(membershipId)
      if (!membership || membership.userId !== userId || membership.status !== 'ACTIVE') throw errors.notFound('That business is not available.')
      const business = await businesses.findById(membership.businessId)
      if (!business || business.status !== 'ACTIVE') throw errors.notFound('That business is not available.')
      await record({ action: 'auth.select_business', actorUserId: userId, actorRole: membership.role, businessId: membership.businessId }, ctx)
      return { membership, business }
    },

    async changePassword({ user, currentPassword, newPassword, ctx }) {
      if (!(await hasher.verify(user.passwordHash, currentPassword))) {
        await record({ action: 'auth.password_change', actorUserId: user.id, outcome: 'FAILED', reason: 'wrong-current-password' }, ctx)
        throw errors.validation({ currentPassword: 'Your current password is not correct.' })
      }
      const problem = passwordProblem(newPassword, { identifiers: [user.email, user.mobile], current: currentPassword })
      if (problem) throw errors.validation({ newPassword: problem })
      const updated = await users.setPassword(user.id, await hasher.hash(newPassword))
      await record({ action: 'auth.password_change', actorUserId: user.id }, ctx)
      return updated
    },

    async recordLogout({ userId, kind, ctx }) {
      await record({ action: 'auth.logout', actorUserId: userId, metadata: { kind } }, ctx)
    },
  }
}
