import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { addMissingGst } from '../../data/store.js'
import { billTaxBreakup, billTotal, lineTax } from '../../lib/billing.js'
import { addToCart, saveBill } from '../billing/cart.js'
import { saveCustomer, validateCustomer } from '../customers/customers.js'
import { saveProduct } from '../products/catalog.js'
import { saveSettings } from '../settings/settings.js'
import { buildGstSnapshot, gstPreviewBill, gstinError, hsnError, validateGstProfile } from './gst.js'

const TODAY = new Date(2026, 11, 17)
const seed = () => createSeed(TODAY)
const gstOn = () => { const d = seed(); return { ...d, business: { ...d.business, gst: { ...d.business.gst, enabled: true } } } }
const input = (data, name, qty, extra = {}) => ({
  customer: { id: 'cus-2' }, date: '2026-12-17', paid: '', method: 'Cash',
  lines: addToCart([], data.products.find((p) => p.name === name)).map((l) => ({ ...l, qty: String(qty) })), ...extra,
})

describe('validation', () => {
  it('checks GSTIN format and state code', () => {
    expect(gstinError('27ABCDE1234F1Z5')).toBe(null)
    expect(Boolean(gstinError('27ABCDE1234F1Z'))).toBe(true)
    expect(Boolean(gstinError('99ABCDE1234F1Z5'))).toBe(true)
    expect(gstinError('27abcde1234f1z5')).toBe(null)
  })
  it('checks HSN/SAC length', () => {
    expect(hsnError('2523')).toBe(null)
    expect(hsnError('995411')).toBe(null)
    expect(Boolean(hsnError('25'))).toBe(true)
    expect(Boolean(hsnError('25A3'))).toBe(true)
  })
  it('validates the GST profile only as strictly as needed', () => {
    expect(validateGstProfile({ enabled: false, gstin: '', legalName: '', address: '', stateCode: '' }).gst.enabled).toBe(false)
    const bad = validateGstProfile({ enabled: true, gstin: '', legalName: '', address: '', stateCode: '' }).errors
    expect(Boolean(bad.gstin && bad.legalName && bad.address && bad.stateCode)).toBe(true)
    expect(Boolean(validateGstProfile({ enabled: true, gstin: '27ABCDE1234F1Z5', legalName: 'A', address: 'B', stateCode: '29' }).errors.stateCode)).toBe(true)
  })
  it('saves settings with the GST profile and rejects an invalid one', () => {
    const data = seed()
    const form = { ...data.business, gst: { ...data.business.gst, enabled: true } }
    expect(saveSettings(data, form).data.business.gst.enabled).toBe(true)
    expect(Boolean(saveSettings(data, { ...form, gst: { ...form.gst, gstin: 'bad' } }).errors.gst.gstin)).toBe(true)
  })
  it('validates optional customer GST fields', () => {
    const data = seed()
    const base = { name: 'New Cust', mobile: '9876500001' }
    expect(validateCustomer(data.customers, base).customer.gstin).toBe('')
    expect(Boolean(validateCustomer(data.customers, { ...base, gstin: 'nope' }).errors.gstin)).toBe(true)
    expect(Boolean(validateCustomer(data.customers, { ...base, gstin: '29ABCDE1234F1Z3', stateCode: '27' }).errors.stateCode)).toBe(true)
    expect(validateCustomer(data.customers, { ...base, gstin: '29abcde1234f1z3' }).customer.stateCode).toBe('29')
    expect(saveCustomer(data, { ...base, gstin: '29ABCDE1234F1Z3' }).data.customers.at(-1).gstin).toBe('29ABCDE1234F1Z3')
  })
  it('stores HSN and rate on products and rejects bad ones', () => {
    const data = seed()
    const p = data.products[0]
    const edit = (extra) => saveProduct(data, { id: p.id, name: p.name, categoryId: p.categoryId, unit: p.unit, rate: '420', ...extra })
    expect(edit({ hsn: '2523', gstRate: '18' }).data.products[0].gstRate).toBe(18)
    expect(edit({ hsn: '', gstRate: '' }).data.products[0].gstRate).toBe(null)
    expect(Boolean(edit({ hsn: '12' }).errors.hsn)).toBe(true)
    expect(edit({ gstRate: '7' }).data.products[0].gstRate).toBe(7)
    expect(edit({ gstRate: '2.5' }).data.products[0].gstRate).toBe(2.5)
    expect(Boolean(edit({ gstRate: '101' }).errors.gstRate)).toBe(true)
    expect(Boolean(edit({ gstRate: '-1' }).errors.gstRate)).toBe(true)
    expect(Boolean(edit({ gstRate: 'abc' }).errors.gstRate)).toBe(true)
  })
})

describe('calculations', () => {
  const items = [{ ratePaise: 10050, qty: 3, gstRate: 18 }, { ratePaise: 999, qty: 1, gstRate: 5 }, { ratePaise: 500, qty: 2 }]
  it('adds tax on top per line, rounded to the paisa', () => {
    expect(lineTax(items[0])).toBe(5427) // 30150 * 18% = 5427
    expect(lineTax(items[1])).toBe(50) // 49.95 -> 50
    expect(lineTax(items[2])).toBe(0)
    expect(billTotal(items)).toBe(30150 + 5427 + 999 + 50 + 1000)
  })
  it('splits CGST and SGST for same-state supply so the halves add up', () => {
    const t = billTaxBreakup(items, 'intra')
    expect(t.cgst + t.sgst).toBe(t.tax)
    expect(t.igst).toBe(0)
    expect(t.cgst).toBe(2738)
    expect(t.sgst).toBe(2739)
    expect(t.taxable).toBe(30150 + 999 + 1000)
    expect(t.byRate.map((r) => r.rate)).toEqual([0, 5, 18])
  })
  it('charges IGST for inter-state supply', () => {
    const t = billTaxBreakup(items, 'inter')
    expect(t.igst).toBe(t.tax)
    expect(t.cgst + t.sgst).toBe(0)
  })
  it('items without a rate keep non-GST totals unchanged', () => {
    const plain = [{ ratePaise: 1000, qty: 2 }]
    expect(billTotal(plain)).toBe(2000)
  })
})

describe('billing in GST mode', () => {
  it('stays non-GST when the mode is off and existing bills are unchanged', () => {
    const data = seed()
    const result = saveBill(data, input(data, 'UltraTech Cement', 10), TODAY)
    expect(result.bill.gst).toBe(undefined)
    expect(result.bill.items[0].gstRate).toBe(undefined)
    expect(selectBills(data).find((b) => b.number === 'ST-0018').totalPaise).toBe(2750000)
  })
  it('snapshots HSN, rate and supply on a GST bill; same state is intra', () => {
    const data = gstOn()
    const { bill, data: next } = saveBill(data, input(data, 'UltraTech Cement', 10), TODAY)
    expect(bill.items[0].hsn).toBe('2523')
    expect(bill.items[0].gstRate).toBe(18)
    expect(bill.gst.supply).toBe('intra')
    expect(bill.gst.customerGstin).toBe('27ABCDE1234F1Z5')
    expect(bill.gst.businessGstin).toBe('27ABCDE1234F1Z5')
    expect(selectBills(next).find((b) => b.id === bill.id).totalPaise).toBe(Math.round(420000 * 1.18))
  })
  it('uses IGST for an out-of-state customer or place of supply override', () => {
    const data = gstOn()
    expect(saveBill(data, input(data, 'UltraTech Cement', 1, { customer: { id: 'cus-3' } }), TODAY).bill.gst.supply).toBe('inter')
    expect(saveBill(data, input(data, 'UltraTech Cement', 1, { placeOfSupply: '29' }), TODAY).bill.gst.supply).toBe('inter')
    expect(saveBill(data, input(data, 'UltraTech Cement', 1, { customer: { id: 'cus-1' } }), TODAY).bill.gst.supply).toBe('intra')
  })
  it('keeps the bill unchanged when profile, product or customer change later', () => {
    const data = gstOn()
    const { bill, data: next } = saveBill(data, input(data, 'UltraTech Cement', 10), TODAY)
    const p = next.products.find((x) => x.id === bill.items[0].productId)
    const edited = saveProduct(next, { id: p.id, name: p.name, categoryId: p.categoryId, unit: p.unit, rate: '500', gstRate: '5', hsn: '9999' }).data
    const after = { ...edited, business: { ...edited.business, gst: { ...edited.business.gst, gstin: '29ABCDE1234F1Z3', enabled: false } } }
    const saved = selectBills(after).find((b) => b.id === bill.id)
    expect(saved.items[0].gstRate).toBe(18)
    expect(saved.totalPaise).toBe(Math.round(420000 * 1.18))
    expect(saved.gst.businessGstin).toBe('27ABCDE1234F1Z5')
  })
  it('a product with no GST rate cannot be billed on a GST invoice', () => {
    const data = gstOn()
    const p = data.products.find((x) => x.gstRate == null)
    const result = saveBill(data, input(data, p.name, 1, { invoiceType: 'GST' }), TODAY)
    expect(Boolean(result.errors.gstRates[p.id])).toBe(true)
  })
  it('blocks GST billing when the profile GSTIN is invalid', () => {
    const data = gstOn()
    const broken = { ...data, business: { ...data.business, gst: { ...data.business.gst, gstin: '' } } }
    expect(Boolean(saveBill(broken, input(broken, 'UltraTech Cement', 1), TODAY).errors.lines)).toBe(true)
  })
  it('a new customer draft carries its GST fields onto the bill', () => {
    const data = gstOn()
    const { customer } = validateCustomer(data.customers, { name: 'Draft Co', mobile: '9876500002', gstin: '29ABCDE1234F1Z3', billingAddress: 'Bengaluru depot' })
    const { bill } = saveBill(data, input(data, 'UltraTech Cement', 1, { customer: { draft: customer } }), TODAY)
    expect(bill.gst.supply).toBe('inter')
    expect(bill.gst.customerBillingAddress).toBe('Bengaluru depot')
  })
  it('snapshot uses the customer address when no billing address is set', () => {
    const data = gstOn()
    expect(buildGstSnapshot(data, data.customers[1]).customerBillingAddress).toBe(data.customers[1].address)
  })
  it('builds a sample preview from saved data without storing it', () => {
    const data = seed()
    const preview = gstPreviewBill(data)
    expect(Boolean(preview.gst) && preview.totalPaise > 0).toBe(true)
    expect(data.bills.every((b) => !b.gst)).toBe(true)
    expect(gstPreviewBill({ ...data, business: { ...data.business, gst: { ...data.business.gst, gstin: '' } } })).toBe(null)
  })
})

describe('upgrade of old saved data', () => {
  it('adds the GST profile, product tax fields and customer fields', () => {
    const data = seed()
    const old = {
      ...data,
      business: (({ gst, ...rest }) => rest)(data.business),
      products: data.products.map(({ hsn, gstRate, ...rest }) => rest),
      customers: data.customers.map(({ gstin, stateCode, billingAddress, ...rest }) => rest),
    }
    const up = addMissingGst(old, TODAY)
    expect(up.business.gst.enabled).toBe(false)
    expect(up.products[0].gstRate).toBe(18)
    expect(up.customers[1].gstin).toBe('27ABCDE1234F1Z5')
    expect(addMissingGst(up, TODAY)).toBe(up)
  })
})
