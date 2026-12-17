import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { deleteCategory, filterProducts, paginate, productCount, saveCategory, saveProduct } from './catalog.js'

const data = createSeed(new Date(2026, 11, 17))
const input = { name: 'Lime', categoryId: 'cat-6', unit: 'Bag', rate: '150.50' }

describe('categories', () => {
  it('trims names and blocks case-insensitive duplicates', () => {
    expect(Boolean(saveCategory(data, { name: '  cEmEnT ' }).errors)).toBe(true)
    expect(saveCategory(data, { name: '  Paint  ' }).data.categories.at(-1).name).toBe('Paint')
    expect(Boolean(saveCategory(data, { id: 'cat-1', name: 'CEMENT' }).data)).toBe(true)
  })

  it('will not delete a category in use without moving its products', () => {
    expect(Boolean(deleteCategory(data, 'cat-1').errors)).toBe(true)
    const moved = deleteCategory(data, 'cat-1', 'cat-6').data
    expect(moved.products.length).toBe(data.products.length)
    expect(productCount(moved, 'cat-6')).toBe(productCount(data, 'cat-1') + productCount(data, 'cat-6'))
  })
})

describe('products', () => {
  it('validates required fields and rate', () => {
    const { errors } = saveProduct(data, { name: ' ', categoryId: '', unit: '', rate: '-1' })
    expect(Object.keys(errors).sort()).toEqual(['categoryId', 'name', 'rate', 'unit'])
  })

  it('stores the rate in paise', () => {
    expect(saveProduct(data, input).data.products.at(-1).ratePaise).toBe(15050)
  })

  it('keeps old bill snapshots when a product changes', () => {
    const changed = saveProduct(data, { ...input, id: 'prd-1', name: 'Renamed', categoryId: 'cat-1', rate: '999' }).data
    expect(selectBills(changed)).toEqual(selectBills(data))
  })

  it('filters and pages eight at a time', () => {
    expect(filterProducts(data.products, { search: 'cement', categoryId: 'cat-1' }).length).toBe(4)
    const page = paginate(data.products, 99)
    expect(page.page).toBe(3)
    expect(page.rows.length).toBe(8)
  })
})
