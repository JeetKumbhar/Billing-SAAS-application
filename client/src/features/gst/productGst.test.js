import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { addToCart, saveBill, setLineRate } from '../billing/cart.js'
import { saveProduct } from '../products/catalog.js'
import { gstRateError } from './gst.js'

const TODAY = new Date(2026, 11, 17)
const seed = () => createSeed(TODAY)
const prod = (d, name) => d.products.find((p) => p.name === name)
const bill = (d, names, extra = {}) => ({
  customer: { id: 'cus-2' }, date: '2026-12-17', paid: '', method: 'Cash', invoiceType: 'GST',
  lines: names.reduce((lines, n) => addToCart(lines, prod(d, n)), []).map((l) => ({ ...l, qty: '10' })), ...extra,
})
const edit = (d, name, extra) => { const p = prod(d, name); return saveProduct(d, { id: p.id, name: p.name, categoryId: p.categoryId, unit: p.unit, rate: String(p.ratePaise / 100), hsn: p.hsn, gstRate: p.gstRate ?? '', ...extra }) }

describe('product-wise GST rate', () => {
  it('validates 0 to 100 with up to 2 decimals', () => {
    ;['0', '5', '12.5', '0.25', '100'].forEach((v) => expect(gstRateError(v)).toBe(null))
    ;['', '-1', '101', '5.123', 'abc', '1e2', 'NaN'].forEach((v) => expect(Boolean(gstRateError(v))).toBe(true))
  })
  it('different products keep different rates through edit', () => {
    let d = seed()
    d = edit(d, 'Wall Putty', { gstRate: '12', hsn: '3214' }).data
    d = edit(d, 'PVC Pipe 4 inch', { gstRate: '2.5', hsn: '3917' }).data
    expect(prod(d, 'Wall Putty').gstRate).toBe(12)
    expect(prod(d, 'PVC Pipe 4 inch').gstRate).toBe(2.5)
    expect(prod(d, 'UltraTech Cement').gstRate).toBe(18)
  })
  it('a product with an unknown rate is "not configured", never silently 18%', () => {
    const d = seed()
    const unset = d.products.filter((p) => p.gstRate == null)
    expect(unset.length > 0).toBe(true)
    expect(d.products.filter((p) => p.gstRate === 18).every((p) => ['UltraTech Cement', 'ACC Cement', 'Ambuja Cement', 'White Cement', 'TMT Bar 8mm', 'TMT Bar 10mm', 'TMT Bar 12mm'].includes(p.name))).toBe(true)
    const created = saveProduct(d, { name: 'Brand New', categoryId: d.categories[0].id, unit: 'Bag', rate: '10' }).data
    expect(created.products.at(-1).gstRate).toBe(null)
  })
  it('a rate can be cleared back to not configured', () => {
    expect(prod(edit(seed(), 'UltraTech Cement', { gstRate: '' }).data, 'UltraTech Cement').gstRate).toBe(null)
  })
  it('missing config blocks GST mode only; Non-GST still works', () => {
    const d = seed()
    const unset = d.products.find((p) => p.gstRate == null && p.stockQty >= 10).name
    expect(Boolean(saveBill(d, bill(d, [unset]), TODAY).errors.gstRates)).toBe(true)
    const ok = saveBill(d, bill(d, [unset], { invoiceType: 'NON_GST' }), TODAY)
    expect(ok.errors).toBe(undefined)
    expect(prod(ok.data, unset).gstRate).toBe(null)
  })
  it('mixed-rate bill: each line uses its own rate and totals group by rate', () => {
    const d = seed()
    const { bill: b } = saveBill(d, bill(d, ['UltraTech Cement', 'River Sand'], { placeOfSupply: '27' }), TODAY)
    const [cement, sand] = b.items
    expect(cement.gstRate).toBe(18)
    expect(sand.gstRate).toBe(5)
    expect(cement.taxPaise).toBe(Math.round(420000 * 0.18))
    expect(sand.taxPaise).toBe(Math.round(1150000 * 0.05))
    expect(cement.cgstPaise + cement.sgstPaise).toBe(cement.taxPaise)
    expect(cement.igstPaise).toBe(0)
    expect(cement.lineTotalPaise).toBe(cement.taxablePaise + cement.taxPaise)
    const saved = selectBills(saveBill(d, bill(d, ['UltraTech Cement', 'River Sand'], { placeOfSupply: '27' }), TODAY).data).at(-1)
    expect(saved.totalPaise).toBe(cement.lineTotalPaise + sand.lineTotalPaise)
  })
  it('inter-state gives IGST only on every line', () => {
    const d = seed()
    const { bill: b } = saveBill(d, bill(d, ['UltraTech Cement', 'River Sand'], { placeOfSupply: '29' }), TODAY)
    expect(b.items.every((i) => i.igstPaise === i.taxPaise && i.cgstPaise === 0 && i.sgstPaise === 0)).toBe(true)
  })
  it('Non-GST charges nothing even when products have rates, and keeps the product rates', () => {
    const d = seed()
    const r = saveBill(d, bill(d, ['UltraTech Cement', 'River Sand'], { invoiceType: 'NON_GST' }), TODAY)
    expect(selectBills(r.data).at(-1).totalPaise).toBe(420000 + 1150000)
    expect(r.bill.items.some((i) => 'gstRate' in i || 'taxPaise' in i)).toBe(false)
    expect(prod(r.data, 'UltraTech Cement').gstRate).toBe(18)
  })
  it('changing a product GST rate later does not change a saved bill', () => {
    const d = seed()
    const r = saveBill(d, bill(d, ['UltraTech Cement']), TODAY)
    const changed = edit(r.data, 'UltraTech Cement', { gstRate: '5' }).data
    const saved = selectBills(changed).find((b) => b.id === r.bill.id)
    expect(saved.items[0].gstRate).toBe(18)
    expect(saved.totalPaise).toBe(r.bill.items[0].lineTotalPaise)
  })
  it('tax uses the edited bill-line rate and never changes the product default', () => {
    const d = seed()
    const lines = setLineRate(bill(d, ['UltraTech Cement']).lines, prod(d, 'UltraTech Cement').id, '400')
    const r = saveBill(d, { ...bill(d, ['UltraTech Cement']), lines }, TODAY)
    expect(r.bill.items[0].taxablePaise).toBe(400000)
    expect(r.bill.items[0].taxPaise).toBe(72000)
    expect(prod(r.data, 'UltraTech Cement').ratePaise).toBe(42000)
  })
  it('decimal GST rates calculate correctly', () => {
    let d = seed()
    d = edit(d, 'UltraTech Cement', { gstRate: '2.5' }).data
    const r = saveBill(d, bill(d, ['UltraTech Cement'], { placeOfSupply: '27' }), TODAY)
    expect(r.bill.items[0].taxPaise).toBe(10500)
    expect(r.bill.items[0].cgstPaise + r.bill.items[0].sgstPaise).toBe(10500)
  })
  it('stores bill-level challan and vehicle numbers', () => {
    const d = seed()
    const r = saveBill(d, bill(d, ['UltraTech Cement'], { challanNo: ' CH-9 ', vehicleNo: 'MH05 AB 1' }), TODAY)
    expect(r.bill.challanNo).toBe('CH-9')
    expect(r.bill.vehicleNo).toBe('MH05 AB 1')
  })
})
