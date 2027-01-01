import { errors } from '../lib/errors.js'
import { hasPermission } from '../lib/permissions.js'
import { accessView } from '../modules/subscriptions/entitlements.js'
import { inventoryContext } from '../modules/inventory/inventory.config.js'
import { cookieOptions, destroySession } from './session.js'

// Re-reads the user on EVERY request, so disabling an account or changing a password takes effect immediately.
export function authenticate({ users, config, clock }, kind) {
  const limits = config.security[kind]
  return async (req, res, next) => {
    req.auth = null
    const s = req.session
    if (!s?.userId) return next()
    const user = await users.findById(s.userId)
    const fresh = clock.now() - (s.createdAt ?? 0) <= limits.absoluteMs
    const roleOk = user && (kind === 'admin' ? user.platformRole === 'ADMIN' : user.platformRole !== 'ADMIN')
    if (user && roleOk && fresh && user.status === 'ACTIVE' && user.sessionVersion === s.sv) {
      req.auth = { user }
      return next()
    }
    await destroySession(req)
    // destroy() removes req.session; give the request a fresh empty one so a login on the same request still works.
    req.sessionStore.generate(req)
    const { name, ...opts } = cookieOptions(config, kind)
    res.clearCookie(name, opts)
    next()
  }
}

export function requireAuth(req, _res, next) {
  if (!req.auth) return next(errors.unauthenticated())
  next()
}

// Resolves the active business from the SESSION's membership, never from client input.
export function tenantContext({ memberships, businesses, subscriptions, config, clock }, { allowUnselected = false } = {}) {
  return async (req, _res, next) => {
    const membershipId = req.session?.membershipId
    if (!membershipId) return allowUnselected ? next() : next(errors.businessNotSelected())
    const membership = await memberships.findById(membershipId)
    if (!membership || membership.userId !== req.auth.user.id || membership.status !== 'ACTIVE') {
      return next(errors.suspended())
    }
    const business = await businesses.findById(membership.businessId)
    if (!business || business.status !== 'ACTIVE') return next(errors.suspended())
    const sub = await subscriptions.findByBusiness(business.id)
    const cfg = config.security.subscription
    const subscription = accessView(sub, { now: clock.now(), timeZone: business.timezone, graceDays: cfg.graceDays, expiringSoonDays: cfg.expiringSoonDays })
    req.ctx = {
      userId: req.auth.user.id,
      businessId: business.id,
      membershipId: membership.id,
      role: membership.role,
      isPrimaryOwner: membership.isPrimaryOwner,
      permissions: membership.permissions ?? {},
      business: { id: business.id, name: business.name, status: business.status, timezone: business.timezone },
      // Derived from the subscription record on every request, so renewals and expiry apply immediately.
      subscription,
    }
    req.ctx.inventory = inventoryContext(business, subscription)
    next()
  }
}

export const requireContext = (req, _res, next) => (req.ctx ? next() : next(errors.businessNotSelected()))

export const requireRole = (...roles) => (req, _res, next) => (roles.includes(req.ctx?.role) ? next() : next(errors.forbidden()))

export const requirePermission = (key) => (req, _res, next) => (hasPermission(req.ctx, key) ? next() : next(errors.forbidden()))

// A user who still has a temporary password may only use the /auth routes until they change it.
export function requirePasswordChanged(req, _res, next) {
  if (req.auth?.user?.mustChangePassword) return next(errors.passwordChangeRequired())
  next()
}
