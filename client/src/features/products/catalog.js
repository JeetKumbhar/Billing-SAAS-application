// Product and category rules. Each change returns { data } or { errors }, never mutating input.
import { toPaise } from '../../lib/money.js'
import { validateImageMeta } from './productImage.js'

export const UNITS = ['Bag', 'Kg', 'Ton', 'Pc', 'Litre', 'Metre']
export const PAGE_SIZE = 8

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
const nextId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
const replace = (rows, id, changes) => rows.map((row) => (row.id === id ? { ...row, ...changes } : row))

export const productCount = (data, categoryId) => data.products.filter((p) => p.categoryId === categoryId).length

export function saveCategory(data, { id, name }) {
  const value = clean(name)
  if (!value) return { errors: { name: 'Enter a category name.' } }
  const taken = data.categories.some((c) => c.id !== id && c.name.toLowerCase() === value.toLowerCase())
  if (taken) return { errors: { name: `"${value}" already exists.` } }
  const categories = id
    ? replace(data.categories, id, { name: value })
    : [...data.categories, { id: nextId('cat'), name: value, active: true }]
  return { data: { ...data, categories } }
}

export const setCategoryActive = (data, id, active) => ({
  data: { ...data, categories: replace(data.categories, id, { active }) },
})

// A category with products can only be deleted after moving them to another category.
export function deleteCategory(data, id, moveToId) {
  const inUse = productCount(data, id) > 0
  if (inUse && !data.categories.some((c) => c.id === moveToId && c.id !== id && c.active)) {
    return { errors: { moveTo: 'Choose an active category for these products.' } }
  }
  return {
    data: {
      ...data,
      categories: data.categories.filter((c) => c.id !== id),
      products: data.products.map((p) => (p.categoryId === id ? { ...p, categoryId: moveToId } : p)),
    },
  }
}

export function saveProduct(data, input) {
  const name = clean(input.name)
  const unit = clean(input.unit)
  const rate = clean(input.rate)
  const existing = data.products.find((p) => p.id === input.id)
  const category = data.categories.find((c) => c.id === input.categoryId)
  const errors = {}

  if (!name) errors.name = 'Enter a product name.'
  if (!category) errors.categoryId = 'Choose a category.'
  else if (!category.active && existing?.categoryId !== category.id) errors.categoryId = 'This category is inactive.'
  if (!unit) errors.unit = 'Enter a unit.'
  if (!/^\d+(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0) errors.rate = 'Enter a rate above 0, with up to 2 decimals.'
  const imageError = 'image' in input ? validateImageMeta(input.image) : null
  if (imageError) errors.image = imageError
  if (Object.keys(errors).length) return { errors }

  const fields = {
    name, unit, categoryId: category.id, ratePaise: toPaise(rate),
    description: clean(input.description), active: input.active !== false,
    // Leave the image alone unless the caller says what it should be.
    image: 'image' in input ? input.image ?? null : existing?.image ?? null,
  }
  const products = existing
    ? replace(data.products, existing.id, fields)
    : [...data.products, { id: nextId('prd'), ...fields }]
  return { data: { ...data, products } }
}

export function filterProducts(products, { search = '', categoryId = '', status = '' }) {
  const term = search.trim().toLowerCase()
  return products
    .filter((p) => !term || p.name.toLowerCase().includes(term))
    .filter((p) => !categoryId || p.categoryId === categoryId)
    .filter((p) => !status || p.active === (status === 'active'))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function paginate(rows, page, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, page), pages)
  return { rows: rows.slice((current - 1) * size, current * size), page: current, pages, total: rows.length }
}
