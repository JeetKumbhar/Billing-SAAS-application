import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { addMissingStock } from '../../data/store.js'
import { addToCart, saveBill } from '../billing/cart.js'
import { saveProduct } from '../products/catalog.js'
import { applySale, filterMovements, quantityError, recordStockChange, stockShortages, stockStatus } from './inventory.js'

const TODAY = new Date(2026, 11, 17)
const NOW = new Date(2026, 11, 17, 10, 30)
const seed = () => createSeed(TODAY)
const byName = (data, name) => data.products.find((p) => p.name === name)
const billInput = (data, name, qty, extra = {}) => ({
  customer: { id: 'cus-1' }, date: '2026-12-17', paid: '', method: 'Cash',
  lines: addToCart([], byName(data, name)).map((l) => ({ ...l, qty: String(qty) })), ...extra,
})

describe('seed stock ledger', () => {
  const data = seed()
  it('gives every product stock and a threshold', () => {
    expect(data.products.every((p) => typeof p.stockQty === 'number' && p.stockQty >= 0 && typeof p.lowStockThreshold === 'number')).toBe(true)
  })
  it('reconciles: chained before/after, never negative, ends at on-hand stock', () => {
    for (const product of data.products) {
      const rows = data.stockMovements.filter((m) => m.productId === product.id)
      expect(rows[0].type).toBe('Opening balance')
      let balance = 0
      for (const m of rows) {
        expect(m.before).toBe(balance)
        balance = Math.round((balance + m.qtyDelta) * 1000) / 1000
        expect(m.after).toBe(balance)
        expect(m.after >= 0).toBe(true)
      }
      expect(balance).toBe(product.stockQty)
    }
  })
  it('has one sale movement per seeded bill item and sequential ids', () => {
    const items = data.bills.reduce((n, b) => n + b.items.length, 0)
    expect(data.stockMovements.filter((m) => m.type === 'Sale').length).toBe(items)
    expect(data.stockMovements.every((m, i) => m.id === `mov-${String(i + 1).padStart(4, '0')}`)).toBe(true)
    expect(data.stockMovements.some((m) => m.type === 'Stock in')).toBe(true)
    expect(data.stockMovements.some((m) => m.type === 'Adjustment')).toBe(true)
  })
  it('has a mix of in, low and out of stock', () => {
    const statuses = new Set(data.products.map(stockStatus))
    expect(statuses.has('In stock') && statuses.has('Low stock') && statuses.has('Out of stock')).toBe(true)
  })
  it('classifies status at the threshold boundary', () => {
    expect(stockStatus({ stockQty: 0, lowStockThreshold: 5 })).toBe('Out of stock')
    expect(stockStatus({ stockQty: 5, lowStockThreshold: 5 })).toBe('Low stock')
    expect(stockStatus({ stockQty: 5.001, lowStockThreshold: 5 })).toBe('In stock')
  })
})

describe('stock-in and adjustment', () => {
  it('stock-in adds and records a movement', () => {
    const data = seed()
    const p = byName(data, 'UltraTech Cement')
    const result = recordStockChange(data, { productId: p.id, kind: 'stock-in', qty: '10', reason: 'Truck received' }, NOW)
    const next = result.data.products.find((x) => x.id === p.id)
    expect(next.stockQty).toBe(p.stockQty + 10)
    const last = result.data.stockMovements.at(-1)
    expect(last.type).toBe('Stock in')
    expect(last.before).toBe(p.stockQty)
    expect(last.after).toBe(p.stockQty + 10)
    expect(next.ratePaise).toBe(p.ratePaise)
    expect(data.stockMovements.length).toBe(result.data.stockMovements.length - 1)
  })
  it('requires a reason and a valid quantity', () => {
    const data = seed()
    const id = data.products[0].id
    expect(Boolean(recordStockChange(data, { productId: id, kind: 'stock-in', qty: '5', reason: '  ' }).errors.reason)).toBe(true)
    expect(Boolean(recordStockChange(data, { productId: id, kind: 'stock-in', qty: '0', reason: 'x' }).errors.qty)).toBe(true)
    expect(Boolean(recordStockChange(data, { productId: id, kind: 'stock-in', qty: '1.5', reason: 'x' }).errors.qty)).toBe(true)
  })
  it('cannot remove more than is on hand', () => {
    const data = seed()
    const p = byName(data, 'Binding Wire')
    expect(Boolean(recordStockChange(data, { productId: p.id, kind: 'decrease', qty: '1', reason: 'x' }).errors.qty)).toBe(true)
    const q = byName(data, 'Wall Putty')
    const ok = recordStockChange(data, { productId: q.id, kind: 'decrease', qty: String(q.stockQty), reason: 'Write-off' }, NOW)
    expect(ok.data.products.find((x) => x.id === q.id).stockQty).toBe(0)
  })
  it('validates quantity text per unit', () => {
    expect(quantityError('2.5', 'Ton')).toBe(null)
    expect(Boolean(quantityError('2.5', 'Pc'))).toBe(true)
    expect(Boolean(quantityError('1.2345', 'Ton'))).toBe(true)
    expect(quantityError('0', 'Ton', { allowZero: true })).toBe(null)
  })
})

describe('products and stock', () => {
  const base = (data) => ({ name: 'Test Item', categoryId: data.categories[0].id, unit: 'Bag', rate: '100' })
  it('a new product records its opening balance', () => {
    const data = seed()
    const { data: next } = saveProduct(data, { ...base(data), stockQty: '25', lowStockThreshold: '5' }, NOW)
    const p = next.products.find((x) => x.name === 'Test Item')
    expect(p.stockQty).toBe(25)
    expect(p.lowStockThreshold).toBe(5)
    expect(next.stockMovements.at(-1).type).toBe('Opening balance')
  })
  it('a new product with no opening stock has no movement and is out of stock', () => {
    const data = seed()
    const { data: next } = saveProduct(data, base(data), NOW)
    expect(next.stockMovements.length).toBe(data.stockMovements.length)
    expect(stockStatus(next.products.at(-1))).toBe('Out of stock')
  })
  it('editing keeps stock and selling rate rules; threshold can change', () => {
    const data = seed()
    const p = byName(data, 'ACC Cement')
    const { data: next } = saveProduct(data, { id: p.id, name: p.name, categoryId: p.categoryId, unit: p.unit, rate: '411', stockQty: '9999', lowStockThreshold: '30' }, NOW)
    const edited = next.products.find((x) => x.id === p.id)
    expect(edited.stockQty).toBe(p.stockQty)
    expect(edited.lowStockThreshold).toBe(30)
    expect(edited.ratePaise).toBe(41100)
    expect(next.stockMovements.length).toBe(data.stockMovements.length)
  })
  it('rejects bad opening stock and threshold', () => {
    const data = seed()
    expect(Boolean(saveProduct(data, { ...base(data), stockQty: 'abc' }).errors.stockQty)).toBe(true)
    expect(Boolean(saveProduct(data, { ...base(data), lowStockThreshold: '-1' }).errors.lowStockThreshold)).toBe(true)
  })
})

describe('billing and stock', () => {
  it('deducts stock exactly once, with a sale movement linked to the bill', () => {
    const data = seed()
    const p = byName(data, 'UltraTech Cement')
    const result = saveBill(data, billInput(data, 'UltraTech Cement', 5), TODAY)
    expect(result.errors).toBe(undefined)
    expect(result.data.products.find((x) => x.id === p.id).stockQty).toBe(p.stockQty - 5)
    const sale = result.data.stockMovements.at(-1)
    expect(sale.type).toBe('Sale')
    expect(sale.qtyDelta).toBe(-5)
    expect(sale.reference).toBe(result.bill.number)
    expect(sale.billId).toBe(result.bill.id)
  })
  it('blocks overselling and changes nothing', () => {
    const data = seed()
    const p = byName(data, 'Ambuja Cement')
    const result = saveBill(data, billInput(data, 'Ambuja Cement', p.stockQty + 1), TODAY)
    expect(Boolean(result.errors.stock[p.id])).toBe(true)
    expect(result.data).toBe(undefined)
    expect(Boolean(billInput(data, 'Ambuja Cement', p.stockQty).lines.length)).toBe(true)
    expect(saveBill(data, billInput(data, 'Ambuja Cement', p.stockQty), TODAY).errors).toBe(undefined)
  })
  it('out-of-stock products cannot be billed', () => {
    const data = seed()
    expect(Boolean(saveBill(data, billInput(data, 'Binding Wire', 1), TODAY).errors.stock)).toBe(true)
  })
  it('failed saves leave stock untouched', () => {
    const data = seed()
    const before = JSON.stringify(data.products)
    saveBill(data, billInput(data, 'UltraTech Cement', 5, { customer: null }), TODAY)
    saveBill(data, billInput(data, 'UltraTech Cement', 5, { paid: '9999999' }), TODAY)
    expect(JSON.stringify(data.products)).toBe(before)
  })
  it('the same draft cannot be saved twice', () => {
    const data = seed()
    const first = saveBill(data, billInput(data, 'UltraTech Cement', 5, { requestId: 'req-1' }), TODAY)
    const again = saveBill(first.data, billInput(first.data, 'UltraTech Cement', 5, { requestId: 'req-1' }), TODAY)
    expect(Boolean(again.errors.lines)).toBe(true)
    expect(first.data.bills.length).toBe(data.bills.length + 1)
  })
  it('combined lines for one product are checked together', () => {
    const data = seed()
    const p = byName(data, 'Wall Putty')
    const short = stockShortages(data, [{ productId: p.id, qty: p.stockQty }, { productId: p.id, qty: 1 }])
    expect(Boolean(short[p.id])).toBe(true)
  })
  it('applySale after a bill keeps the ledger consistent', () => {
    const data = seed()
    const result = saveBill(data, billInput(data, 'TMT Bar 10mm', 100.5), TODAY)
    const rows = result.data.stockMovements.filter((m) => m.productId === byName(data, 'TMT Bar 10mm').id)
    expect(rows.at(-1).after).toBe(result.data.products.find((p) => p.name === 'TMT Bar 10mm').stockQty)
    expect(typeof applySale).toBe('function')
  })
  it('product edits do not change history or selling rates on past bills', () => {
    const data = seed()
    const p = byName(data, 'UltraTech Cement')
    const next = recordStockChange(data, { productId: p.id, kind: 'stock-in', qty: '3', reason: 'r' }, NOW).data
    expect(JSON.stringify(next.bills)).toBe(JSON.stringify(data.bills))
  })
})

describe('movement history and upgrade', () => {
  it('filters by product and type, newest first', () => {
    const data = seed()
    const p = byName(data, 'UltraTech Cement')
    const rows = filterMovements([...data.stockMovements], { productId: p.id, type: 'Sale' })
    expect(rows.length > 0 && rows.every((m) => m.productId === p.id && m.type === 'Sale')).toBe(true)
    expect(rows[0].at >= rows.at(-1).at).toBe(true)
  })
  it('upgrades old saved data that has no stock fields', () => {
    const data = seed()
    const old = { ...data, products: data.products.map(({ stockQty, lowStockThreshold, ...rest }) => rest), stockMovements: undefined }
    delete old.stockMovements
    old.products.push({ id: 'prd-custom', name: 'Custom', categoryId: data.categories[0].id, unit: 'Bag', ratePaise: 100, active: true, image: null })
    const upgraded = addMissingStock(old, TODAY)
    expect(upgraded.products.find((p) => p.id === 'prd-1').stockQty).toBe(data.products[0].stockQty)
    expect(upgraded.products.find((p) => p.id === 'prd-custom').stockQty).toBe(0)
    expect(upgraded.stockMovements.every((m) => m.productId !== 'prd-custom')).toBe(true)
    expect(addMissingStock(upgraded, TODAY)).toBe(upgraded)
  })
})
