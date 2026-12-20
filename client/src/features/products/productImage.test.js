import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { saveProduct } from './catalog.js'
import { createImageStore } from './imageStore.js'
import { MAX_IMAGE_BYTES, imageMeta, sniffImageType, validateImageFile, validateImageMeta } from './productImage.js'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]
const WEBP = [...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)))
const file = (bytes, name, type, pad = 0) => new File([new Uint8Array(bytes), new Uint8Array(pad)], name, { type })
const check = (f) => validateImageFile(f)

describe('image file rules', () => {
  it('accepts JPEG, PNG and WebP', async () => {
    expect(await check(file(PNG, 'a.png', 'image/png'))).toBe(null)
    expect(await check(file(JPG, 'a.jpg', 'image/jpeg'))).toBe(null)
    expect(await check(file(WEBP, 'a.webp', 'image/webp'))).toBe(null)
  })

  it('rejects SVG, executables, GIF and unknown types', async () => {
    expect(await check(file([60, 115, 118, 103], 'a.svg', 'image/svg+xml'))).toContain('Unsupported file type')
    expect(await check(file([77, 90, 0, 0], 'a.exe', 'application/x-msdownload'))).toContain('Unsupported file type')
    expect(await check(file(PNG, 'a.gif', 'image/gif'))).toContain('Unsupported file type')
    expect(await check(file(PNG, 'a', ''))).toContain('Unsupported file type')
  })

  it('rejects files over 5 MB and empty files', async () => {
    expect(await check(file(PNG, 'big.png', 'image/png', MAX_IMAGE_BYTES))).toContain('The limit is 5.0 MB')
    expect(await check(file(PNG, 'ok.png', 'image/png', MAX_IMAGE_BYTES - 12))).toBe(null)
    expect(await check(new File([], 'e.png', { type: 'image/png' }))).toContain('empty')
  })

  it('rejects a file whose content is not the type it claims', async () => {
    expect(await check(file([60, 115, 118, 103, 0, 0, 0, 0, 0, 0, 0, 0], 'fake.png', 'image/png'))).toContain('not a valid')
    expect(await check(file(JPG, 'swap.png', 'image/png'))).toContain('not a valid')
    expect(sniffImageType(new Uint8Array(PNG))).toBe('image/png')
  })
})

describe('saving a product with an image', () => {
  const data = createSeed(new Date(2026, 11, 17))
  const base = { name: 'Test Cement', categoryId: data.categories[0].id, unit: 'Bag', rate: '350', description: '', active: true }
  const meta = imageMeta(file(PNG, 'cement.png', 'image/png'), 'img-1')

  it('keeps a product valid without an image', () => {
    const added = saveProduct(data, base).data.products.at(-1)
    expect(added.image).toBe(null)
  })

  it('stores image metadata only, never file contents', () => {
    const added = saveProduct(data, { ...base, image: meta }).data.products.at(-1)
    expect(added.image).toEqual({ key: 'img-1', name: 'cement.png', type: 'image/png', size: 12 })
  })

  it('replaces, removes and preserves the image on edit', () => {
    const withImage = saveProduct(data, { ...base, image: meta }).data
    const id = withImage.products.at(-1).id
    const replaced = saveProduct(withImage, { ...base, id, image: { ...meta, key: 'img-2' } }).data.products.at(-1)
    expect(replaced.image.key).toBe('img-2')
    expect(saveProduct(withImage, { ...base, id, image: null }).data.products.at(-1).image).toBe(null)
    expect(saveProduct(withImage, { ...base, id, rate: '360' }).data.products.at(-1).image.key).toBe('img-1')
  })

  it('does not change other product fields or the product count', () => {
    const before = data.products.length
    const out = saveProduct(data, { ...base, image: meta }).data
    expect(out.products.length).toBe(before + 1)
    expect(out.products.slice(0, before)).toEqual(data.products)
  })

  it('rejects bad image metadata and keeps other validation', () => {
    expect(saveProduct(data, { ...base, image: { key: 'x', type: 'image/svg+xml', size: 10 } }).errors.image).toContain('not valid')
    expect(saveProduct(data, { ...base, image: { key: 'x', type: 'image/png', size: MAX_IMAGE_BYTES + 1 } }).errors.image).toContain('not valid')
    expect(saveProduct(data, { ...base, name: ' ', image: meta }).errors.name).toContain('product name')
    expect(validateImageMeta({ src: '/demo/cement.webp', name: 'cement' })).toBe(null)
    expect(validateImageMeta({ src: 'https://example.com/x.png' })).toContain('not valid')
  })
})

describe('image store', () => {
  it('stores, reads and removes files (in-memory fallback)', async () => {
    const store = createImageStore(undefined)
    const blob = new Blob(['x'], { type: 'image/png' })
    await store.put('a', blob)
    expect(await store.get('a')).toBe(blob)
    await store.remove('a')
    expect(await store.get('a')).toBe(null)
    await store.put('b', blob); await store.clear()
    expect(await store.get('b')).toBe(null)
  })
})

describe('seeded demo images', () => {
  const seed = createSeed(new Date(2026, 11, 17))
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  it('gives every seeded product its own bundled image that exists on disk', async () => {
    const { existsSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const srcs = seed.products.map((p) => p.image.src)
    expect(seed.products.length).toBe(24)
    expect(new Set(srcs).size).toBe(24)
    for (const product of seed.products) {
      expect(product.image.src).toBe(`/demo-products/${slug(product.name)}.webp`)
      expect(validateImageMeta(product.image)).toBe(null)
      const file = join(process.cwd(), 'public', product.image.src)
      expect(existsSync(file)).toBe(true)
      expect(statSync(file).size < 50 * 1024).toBe(true)
    }
  })

  it('keeps bundled images valid through a normal product edit', () => {
    const p = seed.products[0]
    const edited = saveProduct(seed, { id: p.id, name: p.name, categoryId: p.categoryId, unit: p.unit, rate: '430', active: true }).data.products[0]
    expect(edited.image).toEqual(p.image)
  })
})

describe('reset', () => {
  it('restores seeded images and clears stored uploads', async () => {
    const { createDemoStore } = await import('../../data/store.js')
    const m = new Map()
    const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
    let cleared = 0
    const store = createDemoStore(storage, () => new Date(2026, 11, 17), () => cleared++)
    const first = store.getData().products[0]
    store.update((d) => saveProduct(d, { id: first.id, name: first.name, categoryId: first.categoryId, unit: first.unit, rate: '430', active: true, image: null }).data)
    expect(store.getData().products[0].image).toBe(null)
    store.reset()
    expect(store.getData().products[0].image.src).toBe('/demo-products/ultratech-cement.webp')
    expect(cleared).toBe(1)
  })
})

describe('upgrading older saved demo data', () => {
  it('adds bundled images to products saved before images existed, and keeps deliberate choices', async () => {
    const { createDemoStore, STORAGE_KEY } = await import('../../data/store.js')
    const old = createSeed(new Date(2026, 11, 17))
    const products = old.products.map(({ image, ...rest }) => rest) // as saved by an older version
    products[1] = { ...products[1], image: null } // owner removed this one
    products[2] = { ...products[2], image: { key: 'img-mine', name: 'mine.png', type: 'image/png', size: 100 } }
    const m = new Map([[STORAGE_KEY, JSON.stringify({ version: 1, data: { ...old, products } })]])
    const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
    const data = createDemoStore(storage, () => new Date(2026, 11, 17)).getData()
    expect(data.products[0].image.src).toBe('/demo-products/ultratech-cement.webp')
    expect(data.products[1].image).toBe(null)
    expect(data.products[2].image.key).toBe('img-mine')
    expect(data.products.length).toBe(24)
    expect(JSON.parse(m.get(STORAGE_KEY)).data.products[0].image.src).toBe('/demo-products/ultratech-cement.webp')
  })
})
