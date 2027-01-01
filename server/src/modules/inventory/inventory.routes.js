import { Router } from 'express'
import { requirePermission, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/core.js'
import { requireFeature } from '../subscriptions/entitlements.js'
import { adjustBody, historyQuery, inventorySettingsBody, lowStockBody, movementListQuery, openingBody, productIdParams, stockInBody } from './inventory.schemas.js'
import { createInventoryService } from './inventory.service.js'

// Reads: any member of a business whose plan includes inventory. Writes: inventory.adjust (or products.manage for the
// alert level). Settings: owner only. The business always comes from req.ctx (the session).
export function createInventoryRouter(deps) {
  const svc = createInventoryService(deps)
  const router = Router()
  const feature = requireFeature('inventory')
  const adjustPerm = requirePermission('inventory.adjust')
  const actorOf = (req) => ({ ...req.ctx, requestId: req.id, ip: req.ip })
  const sendManual = (res, out) => {
    if (out.replayed) res.set('Idempotent-Replayed', 'true')
    res.status(out.replayed ? 200 : 201).json({ data: out.data, meta: { replayed: out.replayed } })
  }

  router.get('/settings/inventory', (req, res) => res.json({ data: svc.getSettings(actorOf(req)) }))
  router.patch('/settings/inventory', requireRole('OWNER'), validate({ body: inventorySettingsBody }), async (req, res) => res.json({ data: await svc.updateSettings(actorOf(req), req.valid.body) }))

  router.get('/stock/summary', feature, async (req, res) => res.json({ data: await svc.summary(actorOf(req)) }))
  router.get('/stock-movements', feature, validate({ query: movementListQuery }), async (req, res) => res.json(await svc.listMovements(actorOf(req), req.valid.query)))
  router.get('/products/:id/stock-history', feature, validate({ params: productIdParams, query: historyQuery }), async (req, res) => res.json(await svc.productHistory(actorOf(req), req.valid.params.id, req.valid.query)))

  router.post('/stock/opening', feature, adjustPerm, validate({ body: openingBody }), async (req, res) => sendManual(res, await svc.opening(actorOf(req), req.valid.body)))
  router.post('/stock/in', feature, adjustPerm, validate({ body: stockInBody }), async (req, res) => sendManual(res, await svc.stockIn(actorOf(req), req.valid.body, req.get('Idempotency-Key'))))
  router.post('/stock/adjust', feature, adjustPerm, validate({ body: adjustBody }), async (req, res) => sendManual(res, await svc.adjust(actorOf(req), req.valid.body, req.get('Idempotency-Key'))))
  router.patch('/products/:id/low-stock', feature, requirePermission('products.manage'), validate({ params: productIdParams, body: lowStockBody }), async (req, res) => res.json({ data: await svc.setLowStock(actorOf(req), req.valid.params.id, req.valid.body) }))
  return router
}
