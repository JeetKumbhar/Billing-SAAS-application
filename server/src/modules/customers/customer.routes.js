import { Router } from 'express'
import { errors } from '../../lib/errors.js'
import { hasPermission } from '../../lib/permissions.js'
import { requirePermission } from '../../middleware/auth.js'
import { validate } from '../../middleware/core.js'
import { customerCreateBody, customerListQuery, customerPatchBody, customerStatusBody, idParams, lookupQuery, statementQuery } from './customer.schemas.js'
import { createCustomerService } from './customer.service.js'

// Customer records hold names, mobile numbers and GSTINs, so they are not open to every member.
// Reading needs customers.manage OR bills.create (billing staff must be able to pick a customer). Writing needs customers.manage.
// The business always comes from req.ctx (the session), never from the client.
const canRead = (req, _res, next) => (hasPermission(req.ctx, 'customers.manage') || hasPermission(req.ctx, 'bills.create') ? next() : next(errors.forbidden()))

export function createCustomerRouter(deps) {
  const svc = createCustomerService(deps)
  const router = Router()
  const manage = requirePermission('customers.manage')
  const actorOf = (req) => ({ ...req.ctx, requestId: req.id, ip: req.ip })

  router.get('/customers', canRead, validate({ query: customerListQuery }), async (req, res) => res.json(await svc.list(actorOf(req), req.valid.query)))
  router.get('/customers/lookup', canRead, validate({ query: lookupQuery }), async (req, res) => res.json({ data: await svc.lookup(actorOf(req), req.valid.query.q) }))
  router.post('/customers', manage, validate({ body: customerCreateBody }), async (req, res) => res.status(201).json({ data: await svc.create(actorOf(req), req.valid.body) }))
  router.get('/customers/:id', canRead, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.get(actorOf(req), req.valid.params.id) }))
  router.patch('/customers/:id', manage, validate({ params: idParams, body: customerPatchBody }), async (req, res) => res.json({ data: await svc.update(actorOf(req), req.valid.params.id, req.valid.body) }))
  router.post('/customers/:id/deactivate', manage, validate({ params: idParams, body: customerStatusBody }), async (req, res) => res.json({ data: await svc.setActive(actorOf(req), req.valid.params.id, false, req.valid.body) }))
  router.post('/customers/:id/reactivate', manage, validate({ params: idParams, body: customerStatusBody }), async (req, res) => res.json({ data: await svc.setActive(actorOf(req), req.valid.params.id, true, req.valid.body) }))
  router.get('/customers/:id/statement', canRead, validate({ params: idParams, query: statementQuery }), async (req, res) => res.json(await svc.statement(actorOf(req), req.valid.params.id, req.valid.query)))
  return router
}
