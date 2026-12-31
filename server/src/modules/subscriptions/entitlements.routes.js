import { Router } from 'express'
import { createSubscriptionService } from './subscription.service.js'

// GET /api/v1/entitlements: what the signed-in business may do, with usage against its limits.
export function createEntitlementsRouter(deps) {
  const svc = createSubscriptionService(deps)
  const router = Router()
  router.get('/entitlements', async (req, res) => res.json({ data: await svc.entitlements(req.ctx) }))
  return router
}
