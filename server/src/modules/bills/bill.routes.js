import { Router } from 'express'
import { errors } from '../../lib/errors.js'
import { hasPermission } from '../../lib/permissions.js'
import { requirePermission } from '../../middleware/auth.js'
import { validate } from '../../middleware/core.js'
import { billListQuery, createBillBody, idParams, voidBody } from './bill.schemas.js'
import { createBillService } from './bill.service.js'

// Bills hold customer details and money, so reading needs a billing, payment or reporting permission. The business always comes from the session.
const READERS = ['bills.create', 'bills.void', 'payments.record', 'reports.view']
const canRead = (req, _res, next) => (READERS.some((p) => hasPermission(req.ctx, p)) ? next() : next(errors.forbidden()))

export function createBillRouter(deps) {
  const svc = createBillService(deps)
  const router = Router()
  const actorOf = (req) => ({ ...req.ctx, requestId: req.id, ip: req.ip })

  router.post('/bills', requirePermission('bills.create'), validate({ body: createBillBody }), async (req, res) => {
    const out = await svc.create(actorOf(req), req.valid.body, req.get('Idempotency-Key'))
    if (out.replayed) res.set('Idempotent-Replayed', 'true')
    res.status(out.replayed ? 200 : 201).json({ data: out.data, meta: { replayed: out.replayed } })
  })
  router.get('/bills', canRead, validate({ query: billListQuery }), async (req, res) => res.json(await svc.list(actorOf(req), req.valid.query)))
  router.get('/bills/:id', canRead, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.get(actorOf(req), req.valid.params.id) }))
  router.get('/bills/:id/invoice-data', canRead, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.invoiceData(actorOf(req), req.valid.params.id) }))
  router.post('/bills/:id/void', requirePermission('bills.void'), validate({ params: idParams, body: voidBody }), async (req, res) => res.json({ data: await svc.void(actorOf(req), req.valid.params.id, req.valid.body) }))
  return router
}
