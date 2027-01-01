import { randomBytes } from 'node:crypto'
import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { IMAGE_RULES, deliveryPrefix, productFolder } from './cloudinary.js'

const MAX_ATTEMPTS = 5

export function createImagesService(deps) {
  const { products, imageIntents: intents, imageCleanup: cleanup, cloudinary: cloud, audit, uow, clock, logger } = deps
  const now = () => clock.now()

  const record = (actor, entry, opts) =>
    audit.record(
      { at: new Date(now()), actorUserId: actor.userId, actorRole: actor.role, businessId: actor.businessId, outcome: 'SUCCESS', requestId: actor.requestId ?? null, ip: truncateIp(actor.ip), metadata: {}, ...entry },
      opts,
    )
  const needCloud = () => {
    if (!cloud) throw errors.unavailable('IMAGES_NOT_CONFIGURED', 'Product images are not available right now. Please contact support.')
    return cloud
  }
  const imageView = (i) => (i ? { url: i.secureUrl, width: i.width, height: i.height, format: i.format, bytes: i.bytes, alt: i.alt ?? null } : null)
  const loadProduct = async (actor, id) => {
    const p = await products.findById(actor.businessId, id)
    if (!p) throw errors.notFound('Product not found.')
    return p
  }

  // Deletes queued assets. Safe to run any time, from any process: a row is retried with backoff until Cloudinary says
  // "ok" or "not found", and gives up (FAILED, visible in the database) after five attempts.
  async function processCleanup({ limit = 50 } = {}) {
    if (!cloud) return { processed: 0, skipped: true }
    let processed = 0
    for (const job of await cleanup.due(now(), limit)) {
      try {
        if ((await cloud.deleteResource(job.publicId)) !== 'ok') throw new Error('Delete was not confirmed.')
        await cleanup.markDone(job.id)
        processed += 1
      } catch (err) {
        const attempts = job.attempts + 1
        await cleanup.markRetry(job.id, { error: err.message, nextAttemptAt: now() + Math.min(2 ** attempts * 60_000, 3_600_000), failed: attempts >= MAX_ATTEMPTS })
        logger?.warn({ publicId: job.publicId, attempts }, 'image cleanup will retry')
      }
    }
    return { processed }
  }
  const tryCleanup = async () => { try { await processCleanup({ limit: 10 }) } catch (err) { logger?.warn({ err: err.message }, 'image cleanup failed') } }

  async function reject(actor, intent, message, { plan = false } = {}) {
    await intents.setStatus(actor.businessId, intent.id, 'PENDING', 'FAILED')
    await cleanup.enqueue(actor.businessId, intent.publicId, 'REJECTED', now())
    await record(actor, { action: 'product.image.reject', targetType: 'Product', targetId: intent.productId, outcome: 'DENIED', metadata: { reason: plan ? 'storage_limit' : 'verification_failed' } })
    await tryCleanup()
    throw plan ? errors.planLimit(message, { image: message }) : errors.validation({ image: message })
  }

  return {
    processCleanup,

    // Step 1. The server decides the folder and the public id; the browser only receives signed parameters.
    async createIntent(actor, productId) {
      const c = needCloud()
      const product = await loadProduct(actor, productId)
      const limitMb = actor.subscription?.limits?.maxImageStorageMb
      if (limitMb !== null && limitMb !== undefined && (await products.imageBytes(actor.businessId)) >= limitMb * 1_048_576) {
        throw errors.planLimit(`Your image storage limit (${limitMb} MB) is full. Remove some images or upgrade your plan.`, { image: 'Storage limit reached.' })
      }
      if ((await intents.countPending(actor.businessId, product.id, now())) >= IMAGE_RULES.maxPendingPerProduct) {
        throw errors.conflict('Too many uploads are already in progress for this product. Wait a few minutes and try again.')
      }
      const folder = productFolder(actor.businessId, product.id)
      const random = randomBytes(12).toString('hex')
      const publicId = `${folder}/${random}`
      const expiresAt = new Date(now() + IMAGE_RULES.intentTtlMs)
      await intents.create(actor.businessId, { productId: product.id, publicId, folder, expiresAt, createdBy: actor.userId })
      const signed = c.signUpload({ folder, publicId: random, timestamp: Math.floor(now() / 1000) })
      // Audit names the event only. Signed parameters and the signature are never logged.
      await record(actor, { action: 'product.image.intent', targetType: 'Product', targetId: product.id })
      return { publicId, expiresAt, maxBytes: IMAGE_RULES.maxBytes, allowedFormats: IMAGE_RULES.uploadFormats.split(','), upload: signed }
    },

    // Step 2. Trusts nothing from the browser: the asset is looked up again at Cloudinary with server credentials.
    async confirm(actor, productId, { publicId, alt }) {
      const c = needCloud()
      const product = await loadProduct(actor, productId)
      const intent = await intents.findByPublicId(actor.businessId, product.id, publicId)
      if (!intent) throw errors.validation({ publicId: 'This upload was not started for this product.' })
      if (intent.status === 'USED') {
        if (product.image?.publicId === publicId) return { image: imageView(product.image), version: product.version } // idempotent repeat
        throw errors.conflict('This upload was already used.')
      }
      if (intent.status !== 'PENDING') throw errors.validation({ publicId: 'This upload is no longer valid. Please start again.' })
      if (now() > new Date(intent.expiresAt).getTime()) {
        await intents.setStatus(actor.businessId, intent.id, 'PENDING', 'EXPIRED')
        await cleanup.enqueue(actor.businessId, intent.publicId, 'ABANDONED', now())
        throw errors.validation({ publicId: 'The upload window expired. Please start again.' })
      }
      let asset
      try {
        asset = await c.getResource(intent.publicId)
      } catch {
        throw errors.unavailable('IMAGES_UNAVAILABLE', 'We could not check the image right now. Please try again.')
      }
      if (!asset) throw errors.validation({ image: 'We could not find the uploaded file. Please upload it and try again.' })

      const bad =
        asset.publicId !== intent.publicId || !asset.publicId.startsWith(`${intent.folder}/`) ? 'The uploaded file is not in the expected location.'
        : asset.resourceType !== 'image' || asset.type !== 'upload' ? 'Only image files are allowed.'
        : !IMAGE_RULES.formats.includes(String(asset.format).toLowerCase()) ? 'Only JPG, PNG or WebP images are allowed.'
        : !Number.isFinite(asset.bytes) || asset.bytes > IMAGE_RULES.maxBytes ? 'The image is larger than 2 MB.'
        : !(asset.width > 0 && asset.height > 0) || asset.width > IMAGE_RULES.maxDimension || asset.height > IMAGE_RULES.maxDimension ? 'The image is larger than 4000 x 4000 pixels.'
        : !String(asset.secureUrl).startsWith(deliveryPrefix(c.cloudName)) ? 'The image address is not valid.'
        : null
      if (bad) await reject(actor, intent, bad)

      const limitMb = actor.subscription?.limits?.maxImageStorageMb
      if (limitMb !== null && limitMb !== undefined) {
        const used = (await products.imageBytes(actor.businessId)) - (product.image?.bytes ?? 0)
        if (used + asset.bytes > limitMb * 1_048_576) await reject(actor, intent, `This image would exceed your storage limit (${limitMb} MB).`, { plan: true })
      }

      const image = {
        publicId: asset.publicId, secureUrl: asset.secureUrl, resourceType: 'image', format: String(asset.format).toLowerCase(), bytes: asset.bytes,
        width: asset.width, height: asset.height, version: asset.version, alt: alt ?? null, uploadedAt: new Date(now()),
      }
      // New asset first, in one transaction with the bookkeeping; the old asset is only queued for deletion afterwards.
      const updated = await uow.run(async (session) => {
        const u = await products.setImage(actor.businessId, product.id, { expectedPublicId: product.image?.publicId, image }, { session })
        if (!u) return null
        await intents.setStatus(actor.businessId, intent.id, 'PENDING', 'USED', { session })
        if (product.image) await cleanup.enqueue(actor.businessId, product.image.publicId, 'REPLACED', now(), { session })
        await record(actor, { action: product.image ? 'product.image.replace' : 'product.image.attach', targetType: 'Product', targetId: product.id, metadata: { bytes: asset.bytes, format: image.format } }, { session })
        return u
      })
      if (!updated) throw errors.conflict('The product image was changed by someone else. Please try again.')
      await tryCleanup()
      return { image: imageView(updated.image), version: updated.version }
    },

    async remove(actor, productId) {
      needCloud()
      const product = await loadProduct(actor, productId)
      if (!product.image) return { removed: false } // already gone: idempotent
      const done = await uow.run(async (session) => {
        const u = await products.clearImage(actor.businessId, product.id, { expectedPublicId: product.image.publicId }, { session })
        if (!u) return false
        await cleanup.enqueue(actor.businessId, product.image.publicId, 'REMOVED', now(), { session })
        await record(actor, { action: 'product.image.remove', targetType: 'Product', targetId: product.id }, { session })
        return true
      })
      await tryCleanup()
      return { removed: done }
    },

    // Periodic system job: expire stale upload intents (queueing their assets for deletion) and retry deletions.
    async sweep() {
      const expired = await intents.expireDue(now())
      for (const e of expired) await cleanup.enqueue(e.businessId, e.publicId, 'ABANDONED', now())
      const { processed = 0 } = await processCleanup({ limit: 100 })
      return { expiredIntents: expired.length, deleted: processed }
    },
  }
}
