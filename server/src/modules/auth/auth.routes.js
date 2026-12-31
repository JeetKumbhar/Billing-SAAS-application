import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { AppError } from '../../lib/errors.js'
import { requireAuth, tenantContext } from '../../middleware/auth.js'
import { validate } from '../../middleware/core.js'
import { cookieOptions, destroySession, startSession } from '../../middleware/session.js'
import { changePasswordBody, loginBody, selectBusinessBody } from './auth.schemas.js'

const ctxOf = (req) => ({ requestId: req.id, ip: req.ip })
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email ?? null, mobile: u.mobile ?? null, mustChangePassword: !!u.mustChangePassword })

export function loginLimiter(config) {
  return rateLimit({
    windowMs: 60_000,
    limit: config.security.loginRatePerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.')),
  })
}

// kind 'business' is mounted at /api/v1/auth, kind 'admin' at /api/v1/admin/auth.
export function createAuthRouter(deps, kind) {
  const { service, config } = deps
  const router = Router()

  router.post('/login', loginLimiter(config), validate({ body: loginBody }), async (req, res) => {
    const { user, selectable } = await service.login({ ...req.valid.body, kind, ctx: ctxOf(req) })
    const membershipId = kind === 'business' && selectable.length === 1 ? selectable[0].membershipId : undefined
    await startSession(req, { userId: user.id, sessionVersion: user.sessionVersion, createdAt: deps.clock.now(), membershipId })
    res.json({
      data: {
        user: publicUser(user),
        needsBusinessSelection: kind === 'business' && selectable.length > 1,
        businesses: kind === 'business' ? selectable : undefined,
        activeBusiness: membershipId ? selectable[0] : undefined,
      },
    })
  })

  router.post('/logout', async (req, res) => {
    if (req.auth) await service.recordLogout({ userId: req.auth.user.id, kind, ctx: ctxOf(req) })
    await destroySession(req)
    const { name, ...opts } = cookieOptions(config, kind)
    res.clearCookie(name, opts)
    res.json({ data: { ok: true } })
  })

  router.get('/me', requireAuth, ...(kind === 'business' ? [tenantContext(deps, { allowUnselected: true })] : []), async (req, res) => {
    const user = req.auth.user
    if (kind === 'admin') return res.json({ data: { user: publicUser(user), role: 'ADMIN' } })
    if (!req.ctx) {
      return res.json({ data: { user: publicUser(user), needsBusinessSelection: true, businesses: await service.selectableMemberships(user.id) } })
    }
    res.json({
      data: {
        user: publicUser(user),
        needsBusinessSelection: false,
        activeBusiness: req.ctx.business,
        role: req.ctx.role,
        isPrimaryOwner: req.ctx.isPrimaryOwner,
        permissions: req.ctx.permissions,
        subscription: { status: req.ctx.subscription.status, accessMode: req.ctx.subscription.accessMode, expiresAt: req.ctx.subscription.expiresAt, remainingDays: req.ctx.subscription.remainingDays, warnings: req.ctx.subscription.warnings },
      },
    })
  })

  if (kind === 'business') {
    router.post('/select-business', requireAuth, validate({ body: selectBusinessBody }), async (req, res) => {
      const { membership, business } = await service.chooseMembership({ userId: req.auth.user.id, membershipId: req.valid.body.membershipId, ctx: ctxOf(req) })
      await startSession(req, { userId: req.auth.user.id, sessionVersion: req.auth.user.sessionVersion, createdAt: req.session.createdAt, membershipId: membership.id })
      res.json({ data: { activeBusiness: { id: business.id, name: business.name }, role: membership.role } })
    })
  }

  router.post('/change-password', requireAuth, validate({ body: changePasswordBody }), async (req, res) => {
    const updated = await service.changePassword({ user: req.auth.user, ...req.valid.body, ctx: ctxOf(req) })
    // Every other session for this user is now invalid (sessionVersion changed); keep this one signed in.
    const keep = { userId: updated.id, sessionVersion: updated.sessionVersion, createdAt: req.session.createdAt, membershipId: req.session.membershipId }
    await startSession(req, keep)
    res.json({ data: { ok: true } })
  })

  return router
}
