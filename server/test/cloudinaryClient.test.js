import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { beforeAll, describe, expect, it } from 'vitest'
import { trustFilter } from '../src/lib/trust.js'
import { tenantFilter } from '../src/lib/tenant.js'
import { productFilter } from '../src/modules/catalogue/catalogue.queries.js'
import { Category } from '../src/modules/catalogue/category.model.js'
import { Product } from '../src/modules/catalogue/product.model.js'
import { IMAGE_RULES, createCloudinaryClient, deliveryPrefix, productFolder } from '../src/modules/images/cloudinary.js'
import { ImageCleanup } from '../src/modules/images/imageCleanup.model.js'
import { ImageUploadIntent } from '../src/modules/images/imageIntent.model.js'

const A = 'a'.repeat(24)
const B = 'b'.repeat(24)

describe('real Cloudinary client (offline parts)', () => {
  const client = createCloudinaryClient({ cloudName: 'demo-cloud', apiKey: 'key123', apiSecret: 'test-secret-not-real' })
  it('signs exactly folder, public_id, timestamp and allowed formats, and never returns the secret', () => {
    const { url, fields } = client.signUpload({ folder: productFolder(A, B), publicId: 'abc123', timestamp: 1700000000 })
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/upload')
    const expected = createHash('sha1').update(`allowed_formats=jpg,png,webp&folder=businesses/${A}/products/${B}&public_id=abc123&timestamp=1700000000test-secret-not-real`).digest('hex')
    expect(fields.signature).toBe(expected)
    expect(fields).toMatchObject({ api_key: 'key123', folder: `businesses/${A}/products/${B}`, public_id: 'abc123', allowed_formats: IMAGE_RULES.uploadFormats })
    expect(JSON.stringify({ url, fields })).not.toContain('test-secret-not-real')
  })
  it('exposes only the delivery prefix and folder helpers it needs', () => {
    expect(deliveryPrefix('demo-cloud')).toBe('https://res.cloudinary.com/demo-cloud/image/upload/')
    expect(productFolder(A, B)).toBe(`businesses/${A}/products/${B}`)
    expect(Object.keys(client).sort()).toEqual(['cloudName', 'deleteResource', 'getResource', 'signUpload'])
  })
})

describe('new models under the production Mongoose settings', () => {
  beforeAll(() => { mongoose.set('sanitizeFilter', true); mongoose.set('strictQuery', true) })
  const cast = (Model, f) => { const q = Model.find(f); q._castConditions(); if (q.error()) throw q.error(); return q.getFilter() }
  it('product and category filters cast once trusted', () => {
    expect(() => cast(Product, trustFilter(tenantFilter(A, productFilter({ search: 'ce(ment', categoryId: B, active: true }))))).not.toThrow()
    expect(() => cast(Product, trustFilter(tenantFilter(A, { _id: { $in: [B] } })))).not.toThrow()
    expect(() => cast(Product, trustFilter(tenantFilter(A, { _id: B, image: { $exists: false } })))).not.toThrow()
    expect(() => cast(Category, trustFilter(tenantFilter(A, { active: true })))).not.toThrow()
  })
  it('keeps the tenant guard on Product and Category', async () => {
    await expect(Product.find({ nameKey: 'x' }).exec()).rejects.toThrow(/businessId/)
    await expect(Category.deleteMany({}).exec()).rejects.toThrow(/businessId/)
    await expect(Product.updateOne({ businessId: A, _id: B }, { $set: { businessId: B } }).exec()).rejects.toThrow(/businessId/)
  })
  it('declares the unique and lookup indexes the design relies on', () => {
    const has = (M, spec, unique) => M.schema.indexes().some(([f, o]) => JSON.stringify(f) === JSON.stringify(spec) && !!o.unique === unique)
    expect(has(Product, { businessId: 1, nameKey: 1 }, true)).toBe(true)
    expect(has(Category, { businessId: 1, nameKey: 1 }, true)).toBe(true)
    expect(has(ImageUploadIntent, { businessId: 1, publicId: 1 }, true)).toBe(true)
    expect(has(ImageCleanup, { publicId: 1 }, true)).toBe(true)
  })
  it('never defaults a GST rate and validates ranges at the model level', async () => {
    const ok = new Product({ businessId: A, categoryId: B, name: 'x', nameKey: 'x', unit: 'Pc', sellingRatePaise: 1 })
    expect(ok.gstRateBp).toBeNull()
    await expect(ok.validate()).resolves.toBeUndefined()
    for (const bad of [{ gstRateBp: 10001 }, { gstRateBp: 1.5 }, { sellingRatePaise: 1.5 }, { sellingRatePaise: -1 }]) {
      await expect(new Product({ businessId: A, categoryId: B, name: 'x', nameKey: 'x', unit: 'Pc', sellingRatePaise: 1, ...bad }).validate()).rejects.toThrow()
    }
  })
})
