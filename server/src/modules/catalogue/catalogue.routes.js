import { Router } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { validate } from '../../middleware/core.js'
import { requireFeature } from '../subscriptions/entitlements.js'
import { createImagesService } from '../images/images.service.js'
import { categoryBody, categoryDeleteQuery, categoryListQuery, idParams, imageConfirmBody, productCreateBody, productListQuery, productPatchBody, productStatusBody } from './catalogue.schemas.js'
import { createCatalogueService } from './catalogue.service.js'

// The business identity always comes from req.ctx (the signed-in session). Reads: any member. Writes: products.manage.
// Tax fields additionally need tax.manage (checked in the service, because it depends on which fields are sent).
const emptyBody = z.strictObject({})

export function createCatalogueRouter(deps) {
  const svc = createCatalogueService(deps)
  const images = createImagesService(deps)
  const router = Router()
  const manage = requirePermission('products.manage')
  const actorOf = (req) => ({ ...req.ctx, requestId: req.id, ip: req.ip })

  router.get('/categories', validate({ query: categoryListQuery }), async (req, res) => res.json({ data: await svc.listCategories(actorOf(req), req.valid.query) }))
  router.post('/categories', manage, validate({ body: categoryBody }), async (req, res) => res.status(201).json({ data: await svc.createCategory(actorOf(req), req.valid.body) }))
  router.patch('/categories/:id', manage, validate({ params: idParams, body: categoryBody }), async (req, res) => res.json({ data: await svc.renameCategory(actorOf(req), req.valid.params.id, req.valid.body) }))
  router.post('/categories/:id/deactivate', manage, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.setCategoryActive(actorOf(req), req.valid.params.id, false) }))
  router.post('/categories/:id/reactivate', manage, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.setCategoryActive(actorOf(req), req.valid.params.id, true) }))
  router.delete('/categories/:id', manage, validate({ params: idParams, query: categoryDeleteQuery }), async (req, res) => res.json({ data: await svc.deleteCategory(actorOf(req), req.valid.params.id, req.valid.query) }))

  router.get('/products', validate({ query: productListQuery }), async (req, res) => res.json(await svc.listProducts(actorOf(req), req.valid.query)))
  router.get('/products/frequently-sold', async (req, res) => res.json(await svc.frequentlySold(actorOf(req))))
  router.get('/products/:id', validate({ params: idParams }), async (req, res) => res.json({ data: await svc.getProduct(actorOf(req), req.valid.params.id) }))
  router.post('/products', manage, validate({ body: productCreateBody }), async (req, res) => res.status(201).json({ data: await svc.createProduct(actorOf(req), req.valid.body) }))
  router.patch('/products/:id', manage, validate({ params: idParams, body: productPatchBody }), async (req, res) => res.json({ data: await svc.updateProduct(actorOf(req), req.valid.params.id, req.valid.body) }))
  router.post('/products/:id/deactivate', manage, validate({ params: idParams, body: productStatusBody }), async (req, res) => res.json({ data: await svc.setProductActive(actorOf(req), req.valid.params.id, false, req.valid.body) }))
  router.post('/products/:id/reactivate', manage, validate({ params: idParams, body: productStatusBody }), async (req, res) => res.json({ data: await svc.setProductActive(actorOf(req), req.valid.params.id, true, req.valid.body) }))
  router.delete('/products/:id', manage, validate({ params: idParams }), async (req, res) => res.json({ data: await svc.deleteProduct(actorOf(req), req.valid.params.id) }))

  // Images: plan must include productImages. Signed upload parameters are never cached.
  const img = [manage, requireFeature('productImages')]
  router.post('/products/:id/image/upload-intent', ...img, validate({ params: idParams, body: emptyBody }), async (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.status(201).json({ data: await images.createIntent(actorOf(req), req.valid.params.id) })
  })
  router.post('/products/:id/image/confirm', ...img, validate({ params: idParams, body: imageConfirmBody }), async (req, res) => res.json({ data: await images.confirm(actorOf(req), req.valid.params.id, req.valid.body) }))
  router.delete('/products/:id/image', ...img, validate({ params: idParams }), async (req, res) => res.json({ data: await images.remove(actorOf(req), req.valid.params.id) }))
  return router
}
