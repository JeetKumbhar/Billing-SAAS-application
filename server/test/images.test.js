import { describe, expect, it } from 'vitest'
import { HDR, createHarness } from './support/harness.js'
import { tenantOf } from './support/tenants.js'

const MB = 1_048_576
async function world({ plan, harness } = {}) {
  const h = await createHarness(harness)
  const A = await tenantOf(h, 'a', { plan })
  const B = await tenantOf(h, 'b')
  const product = async (T, name = 'Bolt') => {
    const cat = (await T.call(T.owner, 'post', '/categories', { name: `Cat ${name}` })).body.data
    return (await T.call(T.owner, 'post', '/products', { name, unit: 'Pc', sellingRatePaise: 100, categoryId: cat.id })).body.data
  }
  // Plays the whole flow: ask for permission, "upload" like the browser would, then confirm.
  const intent = async (T, p, agent = T.owner) => T.call(agent, 'post', `/products/${p.id}/image/upload-intent`)
  const attach = async (T, p, over = {}, { alt } = {}) => {
    const i = await intent(T, p)
    expect(i.status).toBe(201)
    h.cloudinary.upload(i.body.data.publicId, over)
    return { intent: i, res: await T.call(T.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.body.data.publicId, ...(alt ? { alt } : {}) }) }
  }
  return { h, A, B, product, intent, attach }
}

describe('upload intent', () => {
  it('hands out server-chosen, signed parameters for this business and product only', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const r = await intent(A, p)
    expect(r.status).toBe(201)
    expect(r.headers['cache-control']).toBe('no-store')
    const d = r.body.data
    const folder = `businesses/${A.business.id}/products/${p.id}`
    expect(d.publicId).toMatch(new RegExp(`^${folder}/[a-f0-9]{24}$`))
    expect(d.upload.url).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/upload')
    expect(d.upload.fields).toMatchObject({ folder, allowed_formats: 'jpg,png,webp', signature: expect.any(String) })
    expect(`${folder}/${d.upload.fields.public_id}`).toBe(d.publicId)
    expect(d).toMatchObject({ maxBytes: 2 * MB, allowedFormats: ['jpg', 'png', 'webp'] })
    expect(new Date(d.expiresAt).getTime()).toBe(h.time.t + 10 * 60_000)
    expect(JSON.stringify(d)).not.toMatch(/secret/i) // the API secret never leaves the server
  })
  it('uses a fresh random public id each time and ignores anything the client sends', async () => {
    const { A, product, intent } = await world()
    const p = await product(A)
    const a = (await intent(A, p)).body.data.publicId; const b = (await intent(A, p)).body.data.publicId
    expect(a).not.toBe(b)
    for (const body of [{ publicId: 'businesses/x/products/y/evil' }, { folder: 'other' }, { filename: '../../etc/passwd' }, { url: 'https://evil.test/a.jpg' }]) {
      expect((await A.call(A.owner, 'post', `/products/${p.id}/image/upload-intent`, body)).status).toBe(400)
    }
  })
  it('needs products.manage, a plan with product images, Cloudinary configured, and a product of this business', async () => {
    const { A, B, product, intent } = await world()
    const p = await product(A); const pb = await product(B)
    expect((await intent(A, p, A.agents.viewer)).status).toBe(403)
    expect((await intent(A, p, A.agents.manage)).status).toBe(201)
    expect((await intent(A, pb)).status).toBe(404) // Tenant B's product
    expect((await intent(A, { id: 'e'.repeat(24) })).status).toBe(404)
    expect((await intent(A, { id: 'nope' })).status).toBe(404)

    const off = await world({ plan: { features: { productImages: false, gst: true, inventory: true } } })
    const r = await off.intent(off.A, await off.product(off.A))
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('FEATURE_NOT_IN_PLAN')

    const none = await world({ harness: { cloud: false } })
    const r2 = await none.intent(none.A, await none.product(none.A))
    expect(r2.status).toBe(503)
    expect(r2.body.error.code).toBe('IMAGES_NOT_CONFIGURED')
  })
  it('limits simultaneous pending uploads per product', async () => {
    const { A, product, intent } = await world()
    const p = await product(A)
    for (let i = 0; i < 3; i += 1) expect((await intent(A, p)).status).toBe(201)
    expect((await intent(A, p)).status).toBe(409)
  })
  it('is blocked while the subscription is read-only', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const s = h.repos.state.subscriptions.find((x) => x.businessId === A.business.id)
    s.expiresAt = new Date(h.time.t - 30 * 86_400_000); s.graceUntil = new Date(h.time.t - 20 * 86_400_000)
    expect((await intent(A, p)).status).toBe(403)
  })
})

describe('confirm: the server verifies the asset itself', () => {
  it('attaches a verified image and exposes only what the UI needs', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const { res, intent } = await attach(A, p, {}, { alt: 'Hex bolt' })
    expect(res.status).toBe(200)
    expect(res.body.data.image).toEqual({ url: `https://res.cloudinary.com/demo-cloud/image/upload/v1/${intent.body.data.publicId}.jpg`, width: 1200, height: 900, format: 'jpg', bytes: 500_000, alt: 'Hex bolt' })
    expect(res.body.data.version).toBe(1)
    const got = (await A.owner.get(`/api/v1/products/${p.id}`)).body.data
    expect(got.image.url).toMatch(/^https:\/\/res\.cloudinary\.com\/demo-cloud\//)
    expect(JSON.stringify(got)).not.toMatch(/"publicId"/) // the stored id is not exposed as a field; only the delivery URL is
    expect(h.repos.state.imageIntents[0].status).toBe('USED')
    expect(got.version).toBe(1)
  })
  it('is idempotent: confirming twice returns the same image and changes nothing else', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const { intent, res } = await attach(A, p)
    const again = await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: intent.body.data.publicId })
    expect(again.status).toBe(200)
    expect(again.body.data.image).toEqual(res.body.data.image)
    expect(h.repos.state.imageCleanups).toHaveLength(0)
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.version).toBe(1)
  })
  it('rejects a confirm before the file was uploaded, and accepts it once uploaded', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const i = (await intent(A, p)).body.data
    const early = await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })
    expect(early.status).toBe(400)
    expect(early.body.error.fields.image).toMatch(/could not find/)
    h.cloudinary.upload(i.publicId)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })).status).toBe(200)
  })
  it('rejects arbitrary public ids, external URLs and unknown fields', async () => {
    const { h, A, product } = await world()
    const p = await product(A)
    h.cloudinary.upload('someone/elses/asset-1234')
    for (const body of [{ publicId: 'someone/elses/asset-1234' }, { publicId: `businesses/${A.business.id}/products/${p.id}/${'a'.repeat(24)}` }]) {
      expect((await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, body)).status).toBe(400)
    }
    for (const body of [{ url: 'https://evil.test/x.jpg' }, { publicId: 'x'.repeat(30), secureUrl: 'https://evil.test/x.jpg' }, {}]) {
      expect((await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, body)).status).toBe(400)
    }
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.image).toBeNull()
    expect(h.cloudinary.deleted).toEqual([])
  })
  const badAssets = [
    ['oversized file', { bytes: 2 * MB + 1 }, /larger than 2 MB/],
    ['unsupported format', { format: 'gif' }, /JPG, PNG or WebP/],
    ['svg', { format: 'svg' }, /JPG, PNG or WebP/],
    ['not an image resource', { resourceType: 'video' }, /Only image/],
    ['private or authenticated type', { type: 'authenticated' }, /Only image/],
    ['too wide', { width: 4001 }, /4000/],
    ['too tall', { height: 4001 }, /4000/],
    ['zero size', { width: 0, height: 0 }, /4000/],
    ['address on another host', { secureUrl: 'https://evil.test/x.jpg' }, /address is not valid/],
    ['address in another account', { secureUrl: 'https://res.cloudinary.com/other-cloud/image/upload/v1/x.jpg' }, /address is not valid/],
  ]
  for (const [label, over, message] of badAssets) {
    it(`rejects ${label}, deletes the asset and keeps the current image`, async () => {
      const { h, A, product, attach } = await world()
      const p = await product(A)
      const first = await attach(A, p)
      expect(first.res.status).toBe(200)
      const { intent, res } = await attach(A, p, over)
      expect(res.status).toBe(400)
      expect(res.body.error.fields.image).toMatch(message)
      expect(h.cloudinary.deleted).toContain(intent.body.data.publicId) // the bad upload is removed
      expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.image.url).toContain(first.intent.body.data.publicId) // failed replacement kept the old image
      const retry = await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: intent.body.data.publicId })
      expect(retry.status).toBe(400) // the rejected upload cannot be revived
    })
  }
  it('rejects an asset whose reported id or folder does not match what the server issued', async () => {
    const { h, A, B, product, intent } = await world()
    const p = await product(A)
    for (const reported of [`businesses/${B.business.id}/products/${'9'.repeat(24)}/${'a'.repeat(24)}`, 'unrelated-public-id']) {
      const i = (await intent(A, p)).body.data
      h.cloudinary.upload(i.publicId)
      const real = h.cloudinary.getResource
      h.cloudinary.getResource = async (id) => ({ ...(await real(id)), publicId: reported }) // a mismatched answer
      const r = await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })
      h.cloudinary.getResource = real
      expect(r.status).toBe(400)
      expect(r.body.error.fields.image).toMatch(/expected location/)
    }
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.image).toBeNull()
  })
  it('rejects an expired authorization and cleans up the asset', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const i = (await intent(A, p)).body.data
    h.cloudinary.upload(i.publicId)
    h.time.t += 11 * 60_000
    // the test keeps the session alive by signing in again after jumping time
    const fresh = h.agent(); await h.login(fresh, A.people.owner.email)
    const r = await A.call(fresh, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })
    expect(r.status).toBe(400)
    expect(r.body.error.fields.publicId).toMatch(/expired/)
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data?.image ?? null).toBeNull()
  })
  it('reports a Cloudinary outage without attaching anything', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const i = (await intent(A, p)).body.data
    h.cloudinary.failLookup = true
    const r = await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })
    expect(r.status).toBe(503)
    h.cloudinary.failLookup = false; h.cloudinary.upload(i.publicId)
    expect((await A.call(A.owner, 'post', `/products/${p.id}/image/confirm`, { publicId: i.publicId })).status).toBe(200) // and can be retried
  })
})

describe('replace, remove and cleanup', () => {
  it('replaces an image: new one attached first, old one deleted afterwards', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const one = await attach(A, p); const two = await attach(A, p)
    expect(two.res.status).toBe(200)
    const got = (await A.owner.get(`/api/v1/products/${p.id}`)).body.data
    expect(got.image.url).toContain(two.intent.body.data.publicId)
    expect(h.cloudinary.deleted).toEqual([one.intent.body.data.publicId])
    expect(h.repos.state.imageCleanups.map((j) => [j.reason, j.status])).toEqual([['REPLACED', 'DONE']])
    expect(got.version).toBe(2)
  })
  it('keeps the new image attached and retries when deleting the old one fails', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const one = await attach(A, p)
    h.cloudinary.failDeletes = true
    const two = await attach(A, p)
    expect(two.res.status).toBe(200) // the user is not blocked by a cleanup problem
    const job = h.repos.state.imageCleanups[0]
    expect(job).toMatchObject({ publicId: one.intent.body.data.publicId, status: 'PENDING', attempts: 1 })
    h.cloudinary.failDeletes = false
    expect(await h.deps.imageCleanup.due(h.time.t)).toHaveLength(0) // backoff: not due yet
    h.time.t += 5 * 60_000
    const { createImagesService } = await import('../src/modules/images/images.service.js')
    expect(await createImagesService(h.deps).sweep()).toMatchObject({ deleted: 1 })
    expect(h.repos.state.imageCleanups[0].status).toBe('DONE')
    expect(h.cloudinary.deleted).toContain(one.intent.body.data.publicId)
  })
  it('stops retrying after five failed attempts and records FAILED', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    await attach(A, p)
    h.cloudinary.failDeletes = true
    await attach(A, p)
    const { createImagesService } = await import('../src/modules/images/images.service.js')
    for (let i = 0; i < 6; i += 1) { h.time.t += 2 * 3_600_000; await createImagesService(h.deps).sweep() }
    expect(h.repos.state.imageCleanups[0]).toMatchObject({ status: 'FAILED', attempts: 5 })
  })
  it('removes an image: reference cleared, asset deleted, repeat is harmless', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const { intent } = await attach(A, p)
    const r = await A.call(A.owner, 'delete', `/products/${p.id}/image`)
    expect(r.body.data).toEqual({ removed: true })
    expect((await A.owner.get(`/api/v1/products/${p.id}`)).body.data.image).toBeNull()
    expect(h.cloudinary.deleted).toEqual([intent.body.data.publicId])
    expect((await A.call(A.owner, 'delete', `/products/${p.id}/image`)).body.data).toEqual({ removed: false })
  })
  it('queues the image for deletion when the product is deleted', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    const { intent } = await attach(A, p)
    await A.call(A.owner, 'delete', `/products/${p.id}`)
    expect(h.repos.state.imageCleanups[0]).toMatchObject({ publicId: intent.body.data.publicId, reason: 'PRODUCT_DELETED', status: 'PENDING' })
    const { createImagesService } = await import('../src/modules/images/images.service.js')
    await createImagesService(h.deps).sweep()
    expect(h.cloudinary.deleted).toContain(intent.body.data.publicId)
  })
  it('sweeps abandoned uploads: expired intents are marked and their assets deleted', async () => {
    const { h, A, product, intent } = await world()
    const p = await product(A)
    const i = (await intent(A, p)).body.data
    h.cloudinary.upload(i.publicId)
    h.time.t += 11 * 60_000
    const { createImagesService } = await import('../src/modules/images/images.service.js')
    expect(await createImagesService(h.deps).sweep()).toEqual({ expiredIntents: 1, deleted: 1 })
    expect(h.cloudinary.deleted).toEqual([i.publicId])
    expect(h.repos.state.imageIntents[0].status).toBe('EXPIRED')
    expect(await createImagesService(h.deps).sweep()).toEqual({ expiredIntents: 0, deleted: 0 }) // idempotent
  })
  it('the sweep does nothing (and does not crash) when Cloudinary is not configured', async () => {
    const { h } = await world({ harness: { cloud: false } })
    const { createImagesService } = await import('../src/modules/images/images.service.js')
    expect(await createImagesService(h.deps).sweep()).toEqual({ expiredIntents: 0, deleted: 0 })
  })
})

describe('storage limits', () => {
  const plan = { limits: { maxProducts: 100, maxStaff: 2, maxBillsPerMonth: null, maxImageStorageMb: 1 } }
  it('refuses an image that would exceed the plan and deletes it', async () => {
    const { h, A, product, attach } = await world({ plan })
    const p1 = await product(A, 'One'); const p2 = await product(A, 'Two')
    expect((await attach(A, p1, { bytes: 600_000 })).res.status).toBe(200)
    const { intent, res } = await attach(A, p2, { bytes: 600_000 })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('PLAN_LIMIT_REACHED')
    expect(h.cloudinary.deleted).toContain(intent.body.data.publicId)
    expect((await h.deps.usage.forBusiness(A.business.id)).maxImageStorageMb).toBe(1)
  })
  it('counts a replacement against the difference, not both images', async () => {
    const { A, product, attach } = await world({ plan })
    const p = await product(A)
    expect((await attach(A, p, { bytes: 800_000 })).res.status).toBe(200)
    expect((await attach(A, p, { bytes: 900_000 })).res.status).toBe(200)
  })
  it('does not start an upload once storage is full', async () => {
    const { A, product, attach, intent } = await world({ plan })
    const p1 = await product(A, 'One'); const p2 = await product(A, 'Two')
    await attach(A, p1, { bytes: 1_048_576 })
    const r = await intent(A, p2)
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('PLAN_LIMIT_REACHED')
  })
  it('frees the space when an image is removed', async () => {
    const { h, A, product, attach, intent } = await world({ plan })
    const p1 = await product(A, 'One'); const p2 = await product(A, 'Two')
    await attach(A, p1, { bytes: 1_048_576 })
    await A.call(A.owner, 'delete', `/products/${p1.id}/image`)
    expect((await h.deps.usage.forBusiness(A.business.id)).maxImageStorageMb).toBe(0)
    expect((await intent(A, p2)).status).toBe(201)
  })
})

describe('tenant isolation for images', () => {
  it('Tenant A cannot upload to, attach to, replace or delete Tenant B images', async () => {
    const { h, A, B, product, attach, intent } = await world()
    const pa = await product(A, 'Mine'); const pb = await product(B, 'Theirs')
    const theirs = await attach(B, pb)
    expect(theirs.res.status).toBe(200)

    expect((await intent(A, pb)).status).toBe(404)
    expect((await A.call(A.owner, 'delete', `/products/${pb.id}/image`)).status).toBe(404)
    expect((await A.call(A.owner, 'post', `/products/${pb.id}/image/confirm`, { publicId: theirs.intent.body.data.publicId })).status).toBe(404)

    // Use B's existing image/public id on A's own product: must be refused.
    const mine = (await intent(A, pa)).body.data
    const steal = await A.call(A.owner, 'post', `/products/${pa.id}/image/confirm`, { publicId: theirs.intent.body.data.publicId })
    expect(steal.status).toBe(400)
    // A valid intent of A used against B's product: refused too.
    h.cloudinary.upload(mine.publicId)
    expect((await A.call(A.owner, 'post', `/products/${pb.id}/image/confirm`, { publicId: mine.publicId })).status).toBe(404)

    expect(h.cloudinary.deleted).toEqual([])
    expect((await B.owner.get(`/api/v1/products/${pb.id}`)).body.data.image.url).toContain(theirs.intent.body.data.publicId)
  })
  it('an intent from one of A\'s products cannot be used on another of A\'s products', async () => {
    const { h, A, product, intent } = await world()
    const p1 = await product(A, 'One'); const p2 = await product(A, 'Two')
    const i = (await intent(A, p1)).body.data
    h.cloudinary.upload(i.publicId)
    expect((await A.call(A.owner, 'post', `/products/${p2.id}/image/confirm`, { publicId: i.publicId })).status).toBe(400)
  })
  it('Cloudinary folders and public ids contain only the signed-in business and product', async () => {
    const { h, A, B, product, intent } = await world()
    const pa = await product(A, 'Mine'); const pb = await product(B, 'Theirs')
    await intent(A, pa); await intent(B, pb)
    const [a, b] = h.cloudinary.signCalls
    expect(a.folder).toBe(`businesses/${A.business.id}/products/${pa.id}`)
    expect(b.folder).toBe(`businesses/${B.business.id}/products/${pb.id}`)
    expect(a.folder).not.toContain(B.business.id)
  })
})

describe('audit and secrets', () => {
  it('audits image changes without signed parameters or credentials', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    await attach(A, p); await attach(A, p)
    await A.call(A.owner, 'delete', `/products/${p.id}/image`)
    const actions = h.repos.state.audit.filter((e) => e.action.startsWith('product.image')).map((e) => e.action)
    expect(actions).toEqual(['product.image.intent', 'product.image.attach', 'product.image.intent', 'product.image.replace', 'product.image.remove'])
    const everything = JSON.stringify(h.repos.state.audit) + h.logLines.join('\n')
    expect(everything).not.toMatch(/fake-signature|fake-key|api_secret|signature/i)
  })
  it('records rejected uploads as DENIED with a reason code only', async () => {
    const { h, A, product, attach } = await world()
    const p = await product(A)
    await attach(A, p, { bytes: 3 * MB })
    const e = h.repos.state.audit.find((x) => x.action === 'product.image.reject')
    expect(e).toMatchObject({ outcome: 'DENIED', metadata: { reason: 'verification_failed' } })
  })
})
