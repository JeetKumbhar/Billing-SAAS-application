import { Router } from 'express'
import { validate } from '../../middleware/core.js'
import { idParams } from './admin.schemas.js'
import { auditQuery, businessAuditQuery, usageListQuery } from './admin.insights.schemas.js'
import { createInsightsService } from './admin.insights.service.js'

// Read-only. There is intentionally no PATCH/PUT/DELETE for the audit trail: the router has no such route
// and the audit repository has no such method.
export function createInsightsAdminRouter(deps) {
  const svc = createInsightsService(deps)
  const router = Router()
  router.get('/dashboard', async (_req, res) => res.json({ data: await svc.dashboard() }))
  router.get('/audit', validate({ query: auditQuery }), async (req, res) => res.json(await svc.listAudit(req.valid.query)))
  router.get('/businesses/:id/audit', validate({ params: idParams, query: businessAuditQuery }), async (req, res) => res.json(await svc.businessAudit(req.valid.params.id, req.valid.query)))
  router.get('/businesses/:id/usage', validate({ params: idParams }), async (req, res) => res.json({ data: await svc.businessUsage(req.valid.params.id) }))
  router.get('/usage', validate({ query: usageListQuery }), async (req, res) => res.json(await svc.usageList(req.valid.query)))
  return router
}
