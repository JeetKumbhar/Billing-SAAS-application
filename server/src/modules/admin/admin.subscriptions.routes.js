import { Router } from 'express'
import { validate } from '../../middleware/core.js'
import { createSubscriptionService } from '../subscriptions/subscription.service.js'
import {
  activateBody, assignBody, businessIdParams, changeBody, createPlanBody, expireBody, extendBody, listPlansQuery,
  listSubscriptionsQuery, noteBody, planIdParams, suspendBody, updatePlanBody,
} from './admin.subscriptions.schemas.js'

const ctxOf = (req) => ({ requestId: req.id, ip: req.ip })

export function createSubscriptionAdminRouter(deps) {
  const svc = createSubscriptionService(deps)
  const router = Router()
  const actor = (req) => req.auth.user
  const run = (fn) => async (req, res) => res.status(fn.status ?? 200).json({ data: await fn(req) })
  const v = (schemas) => validate(schemas)

  // ----- Plans (no delete route: plans are retired, never removed) -----
  router.post('/plans', v({ body: createPlanBody }), async (req, res) => res.status(201).json({ data: await svc.createPlan({ actor: actor(req), input: req.valid.body, ctx: ctxOf(req) }) }))
  router.get('/plans', v({ query: listPlansQuery }), async (req, res) => res.json({ data: await svc.listPlans(req.valid.query) }))
  router.get('/plans/:id', v({ params: planIdParams }), run((req) => svc.getPlan(req.valid.params.id)))
  router.patch('/plans/:id', v({ params: planIdParams, body: updatePlanBody }), run((req) => svc.updatePlan({ actor: actor(req), id: req.valid.params.id, patch: req.valid.body, ctx: ctxOf(req) })))
  router.post('/plans/:id/retire', v({ params: planIdParams }), run((req) => svc.setPlanStatus({ actor: actor(req), id: req.valid.params.id, status: 'RETIRED', ctx: ctxOf(req) })))
  router.post('/plans/:id/reactivate', v({ params: planIdParams }), run((req) => svc.setPlanStatus({ actor: actor(req), id: req.valid.params.id, status: 'ACTIVE', ctx: ctxOf(req) })))

  // ----- Subscriptions -----
  router.get('/subscriptions', v({ query: listSubscriptionsQuery }), async (req, res) => res.json(await svc.list(req.valid.query)))
  router.get('/subscriptions/alerts', async (_req, res) => res.json({ data: await svc.alerts() }))
  router.post('/subscriptions/sweep', async (_req, res) => res.json({ data: await svc.sweepExpired() }))

  const sub = (path, body, call) => router.post(`/businesses/:id/subscription/${path}`, v({ params: businessIdParams, body }), run((req) => call(req)))
  router.get('/businesses/:id/subscription', v({ params: businessIdParams }), run((req) => svc.get(req.valid.params.id)))
  const base = (req) => ({ actor: actor(req), businessId: req.valid.params.id, ctx: ctxOf(req), ...req.valid.body })
  sub('assign', assignBody, (req) => svc.assign(base(req)))
  sub('change', changeBody, (req) => svc.change(base(req)))
  sub('activate', activateBody, (req) => svc.activate(base(req)))
  sub('suspend', suspendBody, (req) => svc.suspend(base(req)))
  sub('expire', expireBody, (req) => svc.expire(base(req)))
  sub('extend', extendBody, (req) => svc.extend(base(req)))
  sub('note', noteBody, (req) => svc.addNote(base(req)))

  return router
}
