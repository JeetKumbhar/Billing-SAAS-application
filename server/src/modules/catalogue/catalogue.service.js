import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { hasPermission } from '../../lib/permissions.js'
import { assertWithinLimit } from '../subscriptions/entitlements.js'
import { cleanName, nameKey, rankFrequentlySold } from './catalogue.queries.js'

const isDup = (err) => err?.code === 11000

export function registerCatalogueUsage({ usage, products }) {
  usage.register('maxProducts', (businessId) => products.count(businessId))
  usage.register('maxImageStorageMb', async (businessId) => Math.ceil((await products.imageBytes(businessId)) / 1_048_576))
}

export function createCatalogueService(deps) {
  const { categories, products, imageCleanup, audit, uow, clock } = deps
  const guards = deps.productGuards ?? [] // later phases (stock, bills) register "cannot delete, in use" checks
  const now = () => clock.now()

  const record = (actor, entry, opts) =>
    audit.record(
      { at: new Date(now()), actorUserId: actor.userId, actorRole: actor.role, businessId: actor.businessId, outcome: 'SUCCESS', requestId: actor.requestId ?? null, ip: truncateIp(actor.ip), metadata: {}, ...entry },
      opts,
    )

  const categoryView = (c, count) => ({ id: c.id, name: c.name, active: c.active, ...(count === undefined ? {} : { productCount: count }), createdAt: c.createdAt, updatedAt: c.updatedAt })
  const imageView = (i) => (i ? { url: i.secureUrl, width: i.width, height: i.height, format: i.format, bytes: i.bytes, alt: i.alt ?? null } : null)
  // Without active inventory the stock block is not sent at all, so billing and catalogue screens stay free of stock fields.
  const productView = (p, cat, showStock = true) => ({
    id: p.id, name: p.name, categoryId: p.categoryId,
    category: cat ? { id: cat.id, name: cat.name, active: cat.active } : null,
    unit: p.unit, sellingRatePaise: p.sellingRatePaise, description: p.description, hsn: p.hsn, gstRateBp: p.gstRateBp,
    gstConfigured: p.gstRateBp !== null && p.gstRateBp !== undefined,
    active: p.active, sellable: p.active && !!cat?.active,
    stock: showStock ? p.stock : null, image: imageView(p.image), version: p.version, createdAt: p.createdAt, updatedAt: p.updatedAt,
  })
  const withCategories = async (businessId, list, actor) => {
    const cats = await categories.findManyByIds(businessId, list.map((p) => p.categoryId))
    const byId = new Map(cats.map((c) => [c.id, c]))
    return list.map((p) => productView(p, byId.get(p.categoryId), actor?.inventory?.active !== false))
  }

  const requireCategory = async (actor, id, { mustBeActive = false } = {}) => {
    const cat = await categories.findById(actor.businessId, id)
    if (!cat) throw errors.validation({ categoryId: 'This category was not found in your business.' })
    if (mustBeActive && !cat.active) throw errors.validation({ categoryId: 'This category is inactive. Reactivate it or choose another.' })
    return cat
  }

  function checkTaxFields(actor, body) {
    if (!('hsn' in body) && !('gstRateBp' in body)) return
    if (!hasPermission(actor, 'tax.manage')) throw errors.forbidden('You need the tax permission to change GST rate or HSN.')
    if ((body.hsn ?? null) !== null || (body.gstRateBp ?? null) !== null) {
      if (actor.subscription?.features?.gst !== true) throw errors.featureLocked('gst')
    }
  }

  return {
    // ---- categories ----
    async listCategories(actor, { active } = {}) {
      const [list, counts] = await Promise.all([categories.listAll(actor.businessId, { active }), products.countsByCategory(actor.businessId)])
      return list.map((c) => categoryView(c, counts[c.id] ?? 0))
    },
    async createCategory(actor, { name }) {
      const display = cleanName(name)
      try {
        const c = await categories.create(actor.businessId, { name: display, nameKey: nameKey(display), active: true, createdBy: actor.userId, updatedBy: actor.userId })
        await record(actor, { action: 'category.create', targetType: 'Category', targetId: c.id, metadata: { fields: ['name'] } })
        return categoryView(c, 0)
      } catch (err) {
        if (isDup(err)) throw errors.conflict('A category with this name already exists.', { name: 'A category with this name already exists.' })
        throw err
      }
    },
    async renameCategory(actor, id, { name }) {
      const display = cleanName(name)
      try {
        const c = await categories.update(actor.businessId, id, { name: display, nameKey: nameKey(display), updatedBy: actor.userId })
        if (!c) throw errors.notFound('Category not found.')
        await record(actor, { action: 'category.rename', targetType: 'Category', targetId: c.id, metadata: { fields: ['name'] } })
        return categoryView(c, await products.countByCategory(actor.businessId, c.id))
      } catch (err) {
        if (isDup(err)) throw errors.conflict('A category with this name already exists.', { name: 'A category with this name already exists.' })
        throw err
      }
    },
    async setCategoryActive(actor, id, active) {
      const c = await categories.update(actor.businessId, id, { active, updatedBy: actor.userId })
      if (!c) throw errors.notFound('Category not found.')
      await record(actor, { action: active ? 'category.reactivate' : 'category.deactivate', targetType: 'Category', targetId: c.id })
      return categoryView(c, await products.countByCategory(actor.businessId, c.id))
    },
    // Reassign-first rule: a category that still has products cannot be deleted unless they are moved in the same step.
    async deleteCategory(actor, id, { reassignTo } = {}) {
      const cat = await categories.findById(actor.businessId, id)
      if (!cat) throw errors.notFound('Category not found.')
      const count = await products.countByCategory(actor.businessId, id)
      let moved = 0
      if (count > 0 && !reassignTo) throw errors.inUse(`This category still has ${count} product(s). Move them to another category first.`, { productCount: count })
      if (reassignTo) {
        if (reassignTo === id) throw errors.validation({ reassignTo: 'Choose a different category.' })
        await requireCategory(actor, reassignTo, { mustBeActive: true }) // must be an active category of THIS business, even when nothing needs moving
      }
      await uow.run(async (session) => {
        if (count > 0) moved = await products.reassignCategory(actor.businessId, id, reassignTo, { session })
        await categories.remove(actor.businessId, id, { session })
        await record(actor, { action: 'category.delete', targetType: 'Category', targetId: id, metadata: { reassignedProducts: moved } }, { session })
      })
      return { removed: true, reassignedProducts: moved }
    },

    // ---- products ----
    async listProducts(actor, query) {
      const { items, total } = await products.list(actor.businessId, query)
      return { data: await withCategories(actor.businessId, items, actor), meta: { page: query.page, pageSize: query.pageSize, total } }
    },
    async getProduct(actor, id) {
      const p = await products.findById(actor.businessId, id)
      if (!p) throw errors.notFound('Product not found.')
      return (await withCategories(actor.businessId, [p], actor))[0]
    },
    async createProduct(actor, body) {
      checkTaxFields(actor, body)
      await requireCategory(actor, body.categoryId, { mustBeActive: true })
      assertWithinLimit(actor.subscription, 'maxProducts', await products.count(actor.businessId))
      try {
        const p = await products.create(actor.businessId, {
          categoryId: body.categoryId, name: body.name, nameKey: nameKey(body.name), unit: body.unit, sellingRatePaise: body.sellingRatePaise,
          description: body.description ?? null, hsn: body.hsn ?? null, gstRateBp: body.gstRateBp ?? null, active: body.active ?? true,
          createdBy: actor.userId, updatedBy: actor.userId,
        })
        await record(actor, { action: 'product.create', targetType: 'Product', targetId: p.id, metadata: { fields: Object.keys(body) } })
        return (await withCategories(actor.businessId, [p], actor))[0]
      } catch (err) {
        if (isDup(err)) throw errors.conflict('A product with this name already exists.', { name: 'A product with this name already exists.' })
        throw err
      }
    },
    async updateProduct(actor, id, body) {
      const { version, ...changes } = body
      checkTaxFields(actor, changes)
      const current = await products.findById(actor.businessId, id)
      if (!current) throw errors.notFound('Product not found.')
      // Moving to another category must target an active category of THIS business.
      if (changes.categoryId && changes.categoryId !== current.categoryId) await requireCategory(actor, changes.categoryId, { mustBeActive: true })
      const patch = { ...changes, updatedBy: actor.userId }
      if (changes.name !== undefined) patch.nameKey = nameKey(changes.name)
      try {
        const p = await products.updateVersioned(actor.businessId, id, version, patch)
        if (!p) throw errors.staleVersion()
        await record(actor, { action: 'product.update', targetType: 'Product', targetId: p.id, metadata: { fields: Object.keys(changes) } })
        return (await withCategories(actor.businessId, [p], actor))[0]
      } catch (err) {
        if (isDup(err)) throw errors.conflict('A product with this name already exists.', { name: 'A product with this name already exists.' })
        throw err
      }
    },
    async setProductActive(actor, id, active, { version } = {}) {
      const current = await products.findById(actor.businessId, id)
      if (!current) throw errors.notFound('Product not found.')
      if (version !== undefined && version !== current.version) throw errors.staleVersion()
      const p = current.active === active ? current : await products.setStatus(actor.businessId, id, active)
      if (current.active !== active) await record(actor, { action: active ? 'product.reactivate' : 'product.deactivate', targetType: 'Product', targetId: id })
      return (await withCategories(actor.businessId, [p], actor))[0]
    },
    async deleteProduct(actor, id) {
      const p = await products.findById(actor.businessId, id)
      if (!p) throw errors.notFound('Product not found.')
      for (const guard of guards) {
        const reason = await guard(actor.businessId, id)
        if (reason) throw errors.inUse(reason)
      }
      await uow.run(async (session) => {
        if (!(await products.remove(actor.businessId, id, { session }))) throw errors.notFound('Product not found.')
        if (p.image) await imageCleanup.enqueue(actor.businessId, p.image.publicId, 'PRODUCT_DELETED', now(), { session })
        await record(actor, { action: 'product.delete', targetType: 'Product', targetId: id }, { session })
      })
      return { removed: true }
    },

    // ---- Frequently Sold ----
    // Uses ONLY this business's eligible saved bills. The bills module (Phase 25) supplies salesHistory; until it exists
    // there is no history, so the list is empty and the UI hides the section.
    async frequentlySold(actor, { windowDays = 30, limit = 8 } = {}) {
      if (!deps.salesHistory) return { data: [], meta: { windowDays, source: 'NO_BILL_HISTORY' } }
      const since = now() - windowDays * 86_400_000
      const rows = await deps.salesHistory.productBillCounts(actor.businessId, { since })
      const ranked = rankFrequentlySold(rows, { limit: limit * 3 })
      const found = await products.findManyByIds(actor.businessId, ranked.map((r) => String(r.productId)))
      const byId = new Map(found.filter((p) => p.active).map((p) => [p.id, p]))
      const views = await withCategories(actor.businessId, ranked.map((r) => byId.get(String(r.productId))).filter(Boolean), actor)
      return { data: views.filter((v) => v.sellable).slice(0, limit), meta: { windowDays, source: 'BILLS' } }
    },
  }
}
