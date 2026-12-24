import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { addMissingInvoiceFields } from '../../data/store.js'
import { amountInWords, numberToWords } from '../../lib/words.js'
import { saveSettings } from '../settings/settings.js'
import { queueInvoiceDocument } from '../messages/invoiceDelivery.js'
import { addToCart, cartItems, cartTotal, saveBill, setLineField, setLineRate } from './cart.js'

const TODAY = new Date(2026, 11, 17)
const seed = () => createSeed(TODAY)
const prod = (d, name) => d.products.find((p) => p.name === name)
const base = (d, extra = {}) => ({
  customer: { id: 'cus-2' }, date: '2026-12-17', paid: '', method: 'Cash',
  lines: addToCart(addToCart([], prod(d, 'UltraTech Cement')), prod(d, 'TMT Bar 10mm')).map((l) => ({ ...l, qty: l.unit === 'Kg' ? '100' : '10' })),
  ...extra,
})

describe('amount in words', () => {
  it('uses the Indian system', () => {
    expect(numberToWords(0)).toBe('Zero')
    expect(numberToWords(1000)).toBe('One Thousand')
    expect(numberToWords(123456)).toBe('One Lakh Twenty Three Thousand Four Hundred Fifty Six')
    expect(numberToWords(12345678)).toBe('One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight')
    expect(amountInWords(920000)).toBe('Rupees Nine Thousand Two Hundred Only')
    expect(amountInWords(920050)).toBe('Rupees Nine Thousand Two Hundred and Fifty Paise Only')
    expect(amountInWords(5)).toBe('Rupees Zero and Five Paise Only')
  })
})

describe('invoice type on the bill', () => {
  it('saves GST type with snapshots, and tax rows come from the shared calculation', () => {
    const d = seed()
    const { bill } = saveBill(d, base(d, { invoiceType: 'GST', placeOfSupply: '27' }), TODAY)
    expect(bill.invoiceType).toBe('GST')
    expect(bill.gst.supply).toBe('intra')
    expect(bill.items.every((i) => i.hsn && i.gstRate === 18)).toBe(true)
    expect(bill.seller.name).toBe('Sarthak Traders')
  })
  it('Non-GST adds no tax and stores no GST snapshot', () => {
    const d = seed()
    const gst = saveBill(d, base(d, { invoiceType: 'GST' }), TODAY)
    const plain = saveBill(d, base(d, { invoiceType: 'NON_GST' }), TODAY)
    expect(plain.bill.invoiceType).toBe('NON_GST')
    expect(plain.bill.gst).toBe(undefined)
    expect(plain.bill.items.some((i) => 'gstRate' in i || 'hsn' in i)).toBe(false)
    expect(cartTotal(base(d).lines, false)).toBe(4200 * 100 + 6100 * 100)
    expect(cartTotal(base(d).lines, true)).toBe(Math.round(1030000 * 1.18))
    expect(gst.bill.items.length).toBe(plain.bill.items.length)
  })
  it('needs a valid invoice type', () => {
    const d = seed()
    expect(Boolean(saveBill(d, base(d, { invoiceType: '' }), TODAY).errors.invoiceType)).toBe(true)
    expect(Boolean(saveBill(d, base(d, { invoiceType: 'other' }), TODAY).errors.invoiceType)).toBe(true)
  })
  it('switching type keeps lines, quantities and edited rates, and only changes the totals', () => {
    const d = seed()
    let lines = base(d).lines
    lines = setLineRate(lines, lines[0].productId, '400')
    const snapshot = JSON.stringify(lines)
    const gstTotal = cartTotal(lines, true)
    const plainTotal = cartTotal(lines, false)
    expect(gstTotal > plainTotal).toBe(true)
    expect(JSON.stringify(lines)).toBe(snapshot)
    expect(cartTotal(lines, true)).toBe(gstTotal)
    expect(cartItems(lines, false)[0].ratePaise).toBe(40000)
    expect(cartItems(lines, true)[0].ratePaise).toBe(40000)
  })
  it('an edited rate is used on the bill and never changes the product default', () => {
    const d = seed()
    const lines = setLineRate(base(d).lines, prod(d, 'UltraTech Cement').id, '400')
    const { bill, data: out } = saveBill(d, { ...base(d, { invoiceType: 'GST' }), lines }, TODAY)
    expect(bill.items[0].ratePaise).toBe(40000)
    expect(out.products.find((p) => p.name === 'UltraTech Cement').ratePaise).toBe(42000)
  })
  it('saves transport, due date, and per-line challan, vehicle and size', () => {
    const d = seed()
    const lines = setLineField(setLineField(setLineField(base(d).lines, base(d).lines[0].productId, 'challanNo', ' C-1 '), base(d).lines[0].productId, 'vehicleNo', 'MH05 1'), base(d).lines[0].productId, 'size', '50 kg')
    const { bill } = saveBill(d, base(d, { lines, invoiceType: 'NON_GST', transportName: ' Demo  Transport ', paymentDueDate: '2026-12-31' }), TODAY)
    expect(bill.transportName).toBe('Demo Transport')
    expect(bill.paymentDueDate).toBe('2026-12-31')
    expect(bill.items[0].challanNo).toBe('C-1')
    expect(bill.items[0].vehicleNo).toBe('MH05 1')
    expect(bill.items[0].size).toBe('50 kg')
    expect('challanNo' in bill.items[1]).toBe(false)
  })
  it('rejects a due date before the bill date and over-long details', () => {
    const d = seed()
    expect(Boolean(saveBill(d, base(d, { invoiceType: 'NON_GST', paymentDueDate: '2026-12-01' }), TODAY).errors.paymentDueDate)).toBe(true)
    const lines = setLineField(base(d).lines, base(d).lines[0].productId, 'size', 'x'.repeat(31))
    expect(Boolean(saveBill(d, base(d, { lines, invoiceType: 'NON_GST' }), TODAY).errors.lines)).toBe(true)
  })
  it('deducts stock exactly once for either type, and not on failure', () => {
    const d = seed()
    const stock = prod(d, 'UltraTech Cement').stockQty
    const g = saveBill(d, base(d, { invoiceType: 'GST' }), TODAY).data
    expect(g.products.find((p) => p.name === 'UltraTech Cement').stockQty).toBe(stock - 10)
    const n = saveBill(g, base(g, { invoiceType: 'NON_GST' }), TODAY).data
    expect(n.products.find((p) => p.name === 'UltraTech Cement').stockQty).toBe(stock - 20)
    saveBill(d, base(d, { invoiceType: '' }), TODAY)
    expect(prod(d, 'UltraTech Cement').stockQty).toBe(stock)
  })
  it('keeps the issued invoice details when Settings change later', () => {
    const d = seed()
    const { bill, data } = saveBill(d, base(d, { invoiceType: 'NON_GST' }), TODAY)
    const later = saveSettings(data, { ...data.business, name: 'Renamed', bankName: 'Other', gst: data.business.gst }).data
    expect(later.business.name).toBe('Renamed')
    expect(later.bills.find((b) => b.id === bill.id).seller.name).toBe('Sarthak Traders')
  })
  it('names the simulated document by type', () => {
    const d = { ...seed(), business: { ...seed().business, autoInvoiceDemo: true } }
    const g = saveBill(d, base(d, { invoiceType: 'GST' }), TODAY)
    const n = saveBill(d, base(d, { invoiceType: 'NON_GST' }), TODAY)
    expect(g.data.messageEvents.at(-1).documentName).toBe(`Tax-Invoice-${g.bill.number}.pdf`)
    expect(n.data.messageEvents.at(-1).documentName).toBe(`Invoice-${n.bill.number}.pdf`)
    expect(g.data.messageEvents.at(-1).invoiceType).toBe('GST')
    expect(typeof queueInvoiceDocument).toBe('function')
  })
})

describe('business invoice settings', () => {
  it('validates PAN, IFSC and account number when given', () => {
    const d = seed()
    const form = (extra) => ({ ...d.business, ...extra })
    expect(saveSettings(d, form({})).errors).toBe(undefined)
    expect(Boolean(saveSettings(d, form({ pan: 'bad' })).errors.pan)).toBe(true)
    expect(Boolean(saveSettings(d, form({ bankIfsc: 'XX' })).errors.bankIfsc)).toBe(true)
    expect(Boolean(saveSettings(d, form({ bankAccount: '12' })).errors.bankAccount)).toBe(true)
    expect(saveSettings(d, form({ pan: 'abcde1234f', bankIfsc: 'abcd0123456' })).data.business.pan).toBe('ABCDE1234F')
    expect(saveSettings(d, form({ lateInterestClause: '' })).data.business.lateInterestClause).toBe('')
  })
  it('seed uses fictional masked bank details', () => {
    const b = seed().business
    expect(b.bankAccount.startsWith('XXXX')).toBe(true)
    expect(b.bankIfsc.startsWith('DEMO')).toBe(true)
  })
  it('upgrades old saved data with the new fields', () => {
    const d = seed()
    const old = { ...d, business: Object.fromEntries(Object.entries(d.business).filter(([k]) => !['proprietor', 'pan', 'bankName', 'paymentTerms', 'lateInterestClause', 'bankAccount', 'bankIfsc', 'invocation', 'invoiceTagline'].includes(k))) }
    const up = addMissingInvoiceFields(old, TODAY)
    expect(up.business.bankName).toBe(d.business.bankName)
    expect(addMissingInvoiceFields(up, TODAY)).toBe(up)
  })
})
