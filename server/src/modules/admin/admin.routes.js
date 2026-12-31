import { Router } from 'express'
import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { validate } from '../../middleware/core.js'
import {
  archiveBody, businessStatusBody, createBusinessBody, createOwnerBody, idParams, listBusinessesQuery, listOwnersQuery,
  ownerStatusBody, transferBody, updateBusinessBody, updateOwnerBody,
} from './admin.schemas.js'
import { createInsightsAdminRouter } from './admin.insights.routes.js'
import { createSubscriptionAdminRouter } from './admin.subscriptions.routes.js'
import { createAdminService } from './admin.service.js'

const ctxOf = (req) => ({ requestId: req.id, ip: req.ip })

// Defence in depth: the admin session middleware already checks this, and every admin route checks it again.
export function requirePlatformAdmin(req, _res, next) {
  if (req.auth?.user?.platformRole !== 'ADMIN') return next(errors.forbidden())
  next()
}

export function createAdminRouter(deps) {
  const svc = createAdminService(deps)
  const router = Router()
  const actor = (req) => req.auth.user
  void truncateIp

  router.use(requirePlatformAdmin)
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  // ----- Businesses -----
  router.post('/businesses', validate({ body: createBusinessBody }), async (req, res) => {
    const data = await svc.createBusiness({ actor: actor(req), input: req.valid.body, ctx: ctxOf(req) })
    res.status(201).json({ data })
  })
  router.get('/businesses', validate({ query: listBusinessesQuery }), async (req, res) => res.json(await svc.listBusinesses(req.valid.query)))
  router.get('/businesses/:id', validate({ params: idParams }), async (req, res) => res.json({ data: await svc.getBusiness(req.valid.params.id) }))
  router.patch('/businesses/:id', validate({ params: idParams, body: updateBusinessBody }), async (req, res) => {
    res.json({ data: await svc.updateBusiness({ actor: actor(req), id: req.valid.params.id, patch: req.valid.body, ctx: ctxOf(req) }) })
  })
  router.post('/businesses/:id/status', validate({ params: idParams, body: businessStatusBody }), async (req, res) => {
    res.json({ data: await svc.changeBusinessStatus({ actor: actor(req), id: req.valid.params.id, ...req.valid.body, ctx: ctxOf(req) }) })
  })
  router.post('/businesses/:id/archive', validate({ params: idParams, body: archiveBody }), async (req, res) => {
    res.json({ data: await svc.archiveBusiness({ actor: actor(req), id: req.valid.params.id, ...req.valid.body, ctx: ctxOf(req) }) })
  })
  router.post('/businesses/:id/owners', validate({ params: idParams, body: createOwnerBody }), async (req, res) => {
    const data = await svc.createOwner({ actor: actor(req), businessId: req.valid.params.id, owner: req.valid.body.owner, ctx: ctxOf(req) })
    res.status(201).json({ data })
  })
  router.post('/businesses/:id/transfer-ownership', validate({ params: idParams, body: transferBody }), async (req, res) => {
    res.json({ data: await svc.transferOwnership({ actor: actor(req), businessId: req.valid.params.id, input: req.valid.body, ctx: ctxOf(req) }) })
  })

  // ----- Plans and subscriptions -----
  router.use(createSubscriptionAdminRouter(deps))

  // ----- Dashboard, usage and audit (read-only) -----
  router.use(createInsightsAdminRouter(deps))

  // ----- Owners -----
  router.get('/owners', validate({ query: listOwnersQuery }), async (req, res) => res.json(await svc.listOwners(req.valid.query)))
  router.get('/owners/:id', validate({ params: idParams }), async (req, res) => res.json({ data: await svc.getOwner(req.valid.params.id) }))
  router.patch('/owners/:id', validate({ params: idParams, body: updateOwnerBody }), async (req, res) => {
    res.json({ data: await svc.updateOwner({ actor: actor(req), userId: req.valid.params.id, patch: req.valid.body, ctx: ctxOf(req) }) })
  })
  router.post('/owners/:id/status', validate({ params: idParams, body: ownerStatusBody }), async (req, res) => {
    res.json({ data: await svc.setOwnerStatus({ actor: actor(req), userId: req.valid.params.id, ...req.valid.body, ctx: ctxOf(req) }) })
  })
  router.post('/owners/:id/reset-password', validate({ params: idParams }), async (req, res) => {
    res.json({ data: await svc.resetOwnerPassword({ actor: actor(req), userId: req.valid.params.id, ctx: ctxOf(req) }) })
  })

  return router
}
