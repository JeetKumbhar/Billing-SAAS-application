import mongoose from 'mongoose'
import { Query } from 'mingo'
import { describe, expect, it } from 'vitest'
import { localDate, startOfLocalDay, startOfLocalMonth } from '../src/lib/time.js'
import { computeLine, paymentStatusOf, splitTax, summarize, taxOf, taxableOf } from '../src/lib/tax.js'
import { tenantFilter } from '../src/lib/tenant.js'
import { trustFilter } from '../src/lib/trust.js'
import { amountInWords } from '../src/lib/words.js'
import { Bill } from '../src/modules/bills/bill.model.js'
import { billFilter } from '../src/modules/bills/bill.queries.js'
import { HDR, createHarness } from './support/harness.js'
import { tenantOf } from './support/tenants.js'

// All names, numbers and GSTINs are fictional. The GSTIN is format-valid only.
const GSTIN = '27ABCDE1234F1Z5'
const KEY = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`

async function world({ A: aOpts, harness, taxedProducts = true } = {}) {
  const h = await createHarness(harness)
  const A = await tenantOf(h, 'a', aOpts)
  const B = await tenantOf(h, 'b')
  for (const [T, prefix] of [[A, 'ST'], [B, 'BB']]) {
    T.business.gst = { enabled: true, gstin: GSTIN, legalName: 'Demo Traders Pvt (fictional)', address: '1 Demo Road, Pune', stateCode: '27' }
    T.business.invoice = { prefix, paymentTerms: 'Pay within 15 days', lateInterestClause: null, notes: 'Thank you' }
    T.business.proprietor = 'Demo Proprietor'; T.business.pan = 'ABCDE1234F'
    T.business.bank = { bankName: 'Demo Bank', accountMasked: 'XXXXXXXX1234', ifsc: 'DEMO0001234' }
    T.business.address = { line1: '1 Demo Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' }
    T.business.contact = { mobile: '9000000000' }
  }
  const staff = async (T, email, permissions) => {
    const u = h.make.user({ email })
    h.make.membership(u, T.business, { role: 'STAFF', isPrimaryOwner: false, permissions })
    const a = h.agent(); await h.login(a, email); return a
  }
  A.agents.biller = await staff(A, 'biller-a@demo.invalid', { 'bills.create': true })
  A.agents.billerFull = await staff(A, 'billerfull-a@demo.invalid', { 'bills.create': true, 'bills.editRate': true, 'customers.manage': true })
  A.agents.voider = await staff(A, 'voider-a@demo.invalid', { 'bills.void': true })
  A.agents.reporter = await staff(A, 'reporter-a@demo.invalid', { 'reports.view': true })

  const catalogue = {}
  const mk = async (T, name, over) => {
    const catId = (catalogue[T.key] ??= (await T.call(T.owner, 'post', '/categories', { name: 'General' })).body.data.id)
    const taxless = taxedProducts || T.key !== 'a' ? over : { ...over, hsn: undefined, gstRateBp: undefined }
    const r = await T.call(T.owner, 'post', '/products', { categoryId: catId, name, unit: 'Bag', sellingRatePaise: 42000, ...taxless })
    if (r.status !== 201) throw new Error(`product ${name}: ${JSON.stringify(r.body)}`)
    return r.body.data
  }
  const P = {
    cement: await mk(A, 'Cement', { unit: 'Bag', sellingRatePaise: 42000, hsn: '2523', gstRateBp: 1800 }),
    steel: await mk(A, 'Steel', { unit: 'Kg', sellingRatePaise: 6550, hsn: '7214', gstRateBp: 500 }),
    nails: await mk(A, 'Nails', { unit: 'Kg', sellingRatePaise: 1010, hsn: '7317', gstRateBp: 500 }),
    plain: await mk(A, 'Loose Item', { unit: 'Nos', sellingRatePaise: 1000 }), // no GST rate configured
  }
  const cust = async (T, over = {}) => (await T.call(T.owner, 'post', '/customers', { name: 'Ramesh Builders', mobile: '9876543210', ...over })).body.data
  const bill = (T, agent, body, key = KEY()) => agent.post('/api/v1/bills').set(HDR).set('Idempotency-Key', key).send(body)
  const items3 = [{ productId: P.cement.id, qtyMilli: 2000 }, { productId: P.steel.id, qtyMilli: 12300 }, { productId: P.nails.id, qtyMilli: 1000 }]
  const stockIn = (T, productId, qtyMilli) => T.call(T.owner, 'post', '/stock/in', { productId, qtyMilli }).set ? null : null
  const addStock = async (T, productId, qtyMilli) => T.owner.post('/api/v1/stock/in').set(HDR).set('Idempotency-Key', KEY()).send({ productId, qtyMilli })
  const qty = (T, id) => h.repos.state.products.find((p) => p.id === id && p.businessId === T.business.id).stock.qtyMilli
  void stockIn
  return { h, A, B, P, mk, cust, bill, items3, addStock, qty, today: localDate(h.time.t, 'Asia/Kolkata') }
}
const get = (T, agent, url) => agent.get(`/api/v1${url}`)

describe('bill arithmetic (pure)', () => {
  it('rounds the taxable value half-up to the paisa', () => {
    expect(taxableOf(42000, 2000)).toBe(84000)
    expect(taxableOf(6550, 12300)).toBe(80565)
    expect(taxableOf(1, 500)).toBe(1) // 0.5 paisa rounds up
    expect(taxableOf(1, 499)).toBe(0)
    expect(taxableOf(333, 1500)).toBe(500) // 499.5 rounds up
  })
  it('rounds tax half-up and gives an odd paisa to SGST', () => {
    expect(taxOf(1010, 500)).toBe(51) // 50.5
    expect(taxOf(84000, 1800)).toBe(15120)
    expect(splitTax(51, 'INTRA')).toEqual({ cgstPaise: 25, sgstPaise: 26, igstPaise: 0 })
    expect(splitTax(50, 'INTRA')).toEqual({ cgstPaise: 25, sgstPaise: 25, igstPaise: 0 })
    expect(splitTax(51, 'INTER')).toEqual({ cgstPaise: 0, sgstPaise: 0, igstPaise: 51 })
  })
  it('never mixes regimes on a line and never taxes a no-tax line', () => {
    expect(computeLine({ appliedRatePaise: 1010, qtyMilli: 1000, gstRateBp: 500, supplyType: 'INTRA' })).toEqual({ taxablePaise: 1010, taxPaise: 51, cgstPaise: 25, sgstPaise: 26, igstPaise: 0, lineTotalPaise: 1061 })
    expect(computeLine({ appliedRatePaise: 1010, qtyMilli: 1000, gstRateBp: 500, supplyType: 'INTER' })).toMatchObject({ cgstPaise: 0, sgstPaise: 0, igstPaise: 51 })
    expect(computeLine({ appliedRatePaise: 1010, qtyMilli: 1000, gstRateBp: null })).toEqual({ taxablePaise: 1010, taxPaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, lineTotalPaise: 1010 })
    expect(computeLine({ appliedRatePaise: 1010, qtyMilli: 1000, gstRateBp: 0, supplyType: 'INTRA' }).taxPaise).toBe(0) // an explicit 0% is a real rate
  })
  it('is exact for very large values and refuses absurd lines', () => {
    expect(taxableOf(100_000_000, 1_000_000_000)).toBe(100_000_000_000_000) // far beyond safe float multiplication
    expect(computeLine({ appliedRatePaise: 100_000_000, qtyMilli: 1_000_000_000, gstRateBp: 1800, supplyType: 'INTRA' })).toEqual({ tooLarge: true })
  })
  it('groups by rate and the grouped figures add up to the invoice totals', () => {
    let seed = 7
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
    for (let round = 0; round < 200; round += 1) {
      const supply = round % 2 ? 'INTER' : 'INTRA'
      const lines = Array.from({ length: 1 + rnd(8) }, () => {
        const gstRateBp = [0, 250, 500, 1200, 1800, 2800][rnd(6)]
        return { gstRateBp, ...computeLine({ appliedRatePaise: 1 + rnd(500_000), qtyMilli: 1 + rnd(200_000), gstRateBp, supplyType: supply }) }
      })
      const s = summarize(lines, { gst: true })
      expect(s.totalPaise).toBe(lines.reduce((t, l) => t + l.lineTotalPaise, 0))
      expect(s.taxSummary.reduce((t, r) => t + r.taxablePaise, 0)).toBe(s.subtotalPaise)
      expect(s.taxSummary.reduce((t, r) => t + r.taxPaise, 0)).toBe(s.taxTotalPaise)
      for (const r of s.taxSummary) expect(r.cgstPaise + r.sgstPaise + r.igstPaise).toBe(r.taxPaise)
      expect(s.taxSummary.map((r) => r.rateBp)).toEqual([...new Set(lines.map((l) => l.gstRateBp))].sort((a, b) => a - b))
    }
  })
  it('derives payment status', () => {
    expect(paymentStatusOf(1000, 0)).toBe('UNPAID')
    expect(paymentStatusOf(1000, 1)).toBe('PARTIAL')
    expect(paymentStatusOf(1000, 999)).toBe('PARTIAL')
    expect(paymentStatusOf(1000, 1000)).toBe('PAID')
  })
  it('writes amounts in words the Indian way', () => {
    expect(amountInWords(184774)).toBe('Rupees One Thousand Eight Hundred Forty Seven and Seventy Four Paise Only')
    expect(amountInWords(12_345_600)).toBe('Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only')
    expect(amountInWords(0)).toBe('Rupees Zero Only')
  })
  it('finds local midnight in a time zone', () => {
    expect(new Date(startOfLocalDay('2027-01-01', 'Asia/Kolkata')).toISOString()).toBe('2026-12-31T18:30:00.000Z')
    expect(new Date(startOfLocalMonth(Date.parse('2027-03-01T02:00:00Z'), 'America/New_York')).toISOString()).toBe('2027-02-01T05:00:00.000Z')
  })
})

describe('creating a GST bill', () => {
  it('prices every line with its own product GST rate and splits CGST/SGST inside the state', async () => {
    const { A, cust, bill, items3, today } = await world()
    const c = await cust(A)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: items3 })
    expect(r.status).toBe(201)
    const b = r.body.data
    expect(b).toMatchObject({ number: 'ST-0001', date: today, status: 'FINAL', invoiceType: 'GST', supplyType: 'INTRA', placeOfSupply: { stateCode: '27', stateName: 'Maharashtra' }, subtotalPaise: 165575, taxTotalPaise: 19199, totalPaise: 184774, paidPaise: 0, duePaise: 184774, paymentStatus: 'UNPAID', roundingRule: 'LINE_HALF_UP_ODD_PAISA_TO_SGST_v1', itemCount: 3, version: 0 })
    expect(b.items.map((i) => [i.lineNo, i.nameSnapshot, i.unitSnapshot, i.hsnSnapshot, i.gstRateBpSnapshot, i.qtyMilli, i.defaultRatePaise, i.appliedRatePaise, i.taxablePaise, i.cgstPaise, i.sgstPaise, i.igstPaise, i.lineTotalPaise])).toEqual([
      [1, 'Cement', 'Bag', '2523', 1800, 2000, 42000, 42000, 84000, 7560, 7560, 0, 99120],
      [2, 'Steel', 'Kg', '7214', 500, 12300, 6550, 6550, 80565, 2014, 2014, 0, 84593],
      [3, 'Nails', 'Kg', '7317', 500, 1000, 1010, 1010, 1010, 25, 26, 0, 1061],
    ])
    expect(b.taxSummary).toEqual([
      { rateBp: 500, taxablePaise: 81575, cgstPaise: 2039, sgstPaise: 2040, igstPaise: 0, taxPaise: 4079 },
      { rateBp: 1800, taxablePaise: 84000, cgstPaise: 7560, sgstPaise: 7560, igstPaise: 0, taxPaise: 15120 },
    ])
    expect(b.customerSnapshot).toMatchObject({ name: 'Ramesh Builders', mobile: '9876543210' })
    expect(b.sellerSnapshot).toMatchObject({ name: 'Tenant A', gstin: GSTIN, legalName: 'Demo Traders Pvt (fictional)', stateCode: '27', bank: { accountMasked: 'XXXXXXXX1234' }, address: '1 Demo Road, Pune, Maharashtra, 411001' })
  })
  it('uses IGST for a customer in another state, and the chosen place of supply wins', async () => {
    const { A, cust, bill, items3 } = await world()
    const far = await cust(A, { stateCode: '24' })
    const b = (await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: far.id, items: items3 })).body.data
    expect(b).toMatchObject({ supplyType: 'INTER', placeOfSupply: { stateCode: '24', stateName: 'Gujarat' }, taxTotalPaise: 19199, totalPaise: 184774 })
    expect(b.items.every((i) => i.cgstPaise === 0 && i.sgstPaise === 0 && i.igstPaise === i.taxPaise)).toBe(true)
    expect(b.taxSummary.every((t) => t.cgstPaise === 0 && t.sgstPaise === 0 && t.igstPaise === t.taxPaise)).toBe(true)
    const near = await cust(A, { name: 'Local Buyer', mobile: '9876500001' }) // no state on the customer: defaults to the business state
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: near.id, items: items3 })).body.data.supplyType).toBe('INTRA')
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: near.id, placeOfSupplyStateCode: '29', items: items3 })).body.data).toMatchObject({ supplyType: 'INTER', placeOfSupply: { stateCode: '29', stateName: 'Karnataka' } })
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: far.id, placeOfSupplyStateCode: '27', items: items3 })).body.data.supplyType).toBe('INTRA')
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: near.id, placeOfSupplyStateCode: '99', items: items3 })).status).toBe(400)
  })
  it('keeps the invoice exactly as issued when the product, customer or business change later', async () => {
    const { A, P, cust, bill, items3 } = await world()
    const c = await cust(A)
    const made = (await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: items3 })).body.data
    const before = (await get(A, A.owner, `/bills/${made.id}/invoice-data`)).body.data
    await A.call(A.owner, 'patch', `/products/${P.cement.id}`, { version: 0, name: 'Renamed Cement', sellingRatePaise: 99900, gstRateBp: 2800, hsn: '9999' })
    await A.call(A.owner, 'patch', `/customers/${c.id}`, { version: 0, name: 'Someone Else', gstin: null })
    A.business.name = 'Changed Name'; A.business.gst = { ...A.business.gst, gstin: '27ZZZZZ9999Z1Z5' }
    const after = (await get(A, A.owner, `/bills/${made.id}/invoice-data`)).body.data
    expect(after).toEqual(before)
    expect((await get(A, A.owner, `/bills/${made.id}`)).body.data.items[0]).toMatchObject({ nameSnapshot: 'Cement', appliedRatePaise: 42000, gstRateBpSnapshot: 1800, hsnSnapshot: '2523' })
    expect(after.seller.name).toBe('Tenant A')
    expect(after.customer.name).toBe('Ramesh Builders')
  })
  it('says what is wrong when GST cannot be used, and Non-GST stays possible', async () => {
    const { A, P, cust, bill, items3, h } = await world()
    const c = await cust(A)
    const noRate = await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: [{ productId: P.cement.id, qtyMilli: 1000 }, { productId: P.plain.id, qtyMilli: 1000 }] })
    expect(noRate.status).toBe(400)
    expect(noRate.body.error.fields['items.1.gstRate']).toMatch(/GST rate not set for Loose Item.*Products page.*Non-GST/)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.plain.id, qtyMilli: 1000 }] })).status).toBe(201)
    for (const [patch, words] of [[{ enabled: false }, /not switched on/], [{ gstin: null }, /GSTIN is missing/], [{ gstin: 'BADGSTIN' }, /GSTIN is missing or not in the standard format/], [{ stateCode: '24' }, /does not match its GSTIN/], [{ legalName: null }, /registered business name/]]) {
      // A failed bill rolls the in-memory database back by replacing its rows, so always edit the current row, never a stale reference.
      const setGst = (g) => { h.repos.state.businesses.find((b) => b.id === A.business.id).gst = g }
      const saved = { ...h.repos.state.businesses.find((b) => b.id === A.business.id).gst }
      setGst({ ...saved, ...patch })
      const r = await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: items3 })
      expect(r.status, JSON.stringify(patch)).toBe(400)
      expect(r.body.error.fields.invoiceType).toMatch(words)
      setGst(saved)
    }
  })
  it('needs the GST feature in the plan', async () => {
    const { A, cust, bill, items3 } = await world({ taxedProducts: false, A: { plan: { features: { inventory: true, gst: false, productImages: true, reports: false, whatsapp: false } } } })
    const c = await cust(A)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: [{ productId: items3[0].productId, qtyMilli: 1000 }] })
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('FEATURE_NOT_IN_PLAN')
  })
})

describe('creating a Non-GST bill', () => {
  it('charges no tax and keeps no tax details', async () => {
    const { A, P, cust, bill, items3 } = await world()
    const c = await cust(A)
    const b = (await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [...items3, { productId: P.plain.id, qtyMilli: 3000 }] })).body.data
    expect(b).toMatchObject({ invoiceType: 'NON_GST', subtotalPaise: 168575, taxTotalPaise: 0, totalPaise: 168575, supplyType: null, placeOfSupply: null, taxSummary: [] })
    expect(b.items.every((i) => i.taxPaise === 0 && i.cgstPaise === 0 && i.hsnSnapshot === null && i.gstRateBpSnapshot === null)).toBe(true)
    expect(b.sellerSnapshot.gstin).toBeUndefined()
    const inv = (await get(A, A.owner, `/bills/${b.id}/invoice-data`)).body.data
    expect(inv.taxSummary).toEqual([])
    expect(inv.items.every((i) => i.gstPercent === null)).toBe(true)
  })
  it('works even when the business has no GST profile, but refuses a place of supply', async () => {
    const { A, cust, bill, items3 } = await world()
    A.business.gst = { enabled: false }
    const c = await cust(A)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: items3 })).status).toBe(201)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, placeOfSupplyStateCode: '24', items: items3 })).status).toBe(400)
  })
})

describe('what the client may send', () => {
  it('rejects totals, taxes, snapshots and any business id: the server works everything out', async () => {
    const { A, B, cust, bill, items3 } = await world()
    const c = await cust(A)
    const base = { invoiceType: 'GST', customerId: c.id, items: items3 }
    for (const extra of [{ totalPaise: 1 }, { taxTotalPaise: 0 }, { subtotalPaise: 1 }, { taxSummary: [] }, { supplyType: 'INTER' }, { status: 'VOID' }, { paidPaise: 5 }, { number: 'X-1' }, { sellerSnapshot: { name: 'x' } }, { customerSnapshot: {} }, { businessId: B.business.id }, { BusinessId: B.business.id }]) {
      expect((await bill(A, A.agents.billerFull, { ...base, ...extra })).status, JSON.stringify(extra)).toBe(400)
    }
    for (const extra of [{ taxPaise: 0 }, { gstRateBp: 0 }, { nameSnapshot: 'x' }, { unit: 'Kg' }, { hsn: '1111' }, { taxablePaise: 1 }, { lineTotalPaise: 1 }, { defaultRatePaise: 1 }]) {
      expect((await bill(A, A.agents.billerFull, { ...base, items: [{ ...items3[0], ...extra }] })).status, JSON.stringify(extra)).toBe(400)
    }
  })
  it('validates quantities, rates, dates, lengths and customer choice', async () => {
    const { A, P, cust, bill, items3 } = await world()
    const c = await cust(A)
    const ok = { invoiceType: 'NON_GST', customerId: c.id, items: items3 }
    const line = (o) => ({ ...ok, items: [{ productId: P.cement.id, qtyMilli: 1000, ...o }] })
    const bad = [
      { ...ok, items: [] }, { ...ok, items: Array.from({ length: 101 }, () => items3[0]) }, { ...ok, invoiceType: 'gst' }, { customerId: c.id, items: items3 },
      line({ qtyMilli: 0 }), line({ qtyMilli: -1 }), line({ qtyMilli: 1.5 }), line({ qtyMilli: '1000' }), line({ qtyMilli: 1_000_000_001 }),
      line({ appliedRatePaise: 0 }), line({ appliedRatePaise: -5 }), line({ appliedRatePaise: 10.5 }), line({ appliedRatePaise: 100_000_001 }),
      line({ size: 'x'.repeat(31) }), line({ challanNo: 'x'.repeat(31) }), line({ vehicleNo: 'x'.repeat(31) }), line({ productId: 'nope' }),
      { ...ok, date: '2027-02-30' }, { ...ok, date: 'yesterday' }, { ...ok, date: '1999-12-31' }, { ...ok, paymentDueDate: '31/12/2027' },
      { ...ok, transportName: 'x'.repeat(61) }, { ...ok, challanNo: 'x'.repeat(31) }, { ...ok, vehicleNo: 'x'.repeat(31) },
      { ...ok, newCustomer: { name: 'Both', mobile: '9000012345' } }, { invoiceType: 'NON_GST', items: items3 }, { ...ok, customerId: 'zzz' },
    ]
    for (const body of bad) expect((await bill(A, A.agents.billerFull, body)).status, JSON.stringify(body).slice(0, 120)).toBe(400)
  })
  it('enforces whole numbers for Bag and Pc, and allows fractions for Kg', async () => {
    const { A, P, cust, bill } = await world()
    const c = await cust(A)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.cement.id, qtyMilli: 1500 }] })
    expect(r.status).toBe(400)
    expect(r.body.error.fields['items.0.qtyMilli']).toMatch(/Bag must be a whole number/)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1500 }] })).status).toBe(201)
  })
  it('rejects a future date and a due date before the bill date, and accepts a past date', async () => {
    const { A, cust, bill, items3, h } = await world()
    const c = await cust(A)
    const ok = { invoiceType: 'NON_GST', customerId: c.id, items: items3 }
    const tomorrow = localDate(h.time.t + 86_400_000, 'Asia/Kolkata')
    expect((await bill(A, A.agents.billerFull, { ...ok, date: tomorrow })).body.error.fields.date).toBeTruthy()
    expect((await bill(A, A.agents.billerFull, { ...ok, date: '2026-12-01', paymentDueDate: '2026-11-30' })).body.error.fields.paymentDueDate).toBeTruthy()
    expect((await bill(A, A.agents.billerFull, { ...ok, date: '2026-12-01', paymentDueDate: '2026-12-31', transportName: 'Demo  Transport', challanNo: 'CH-1', vehicleNo: 'MH12AB1234' })).body.data).toMatchObject({ date: '2026-12-01', paymentDueDate: '2026-12-31', transportName: 'Demo Transport', challanNo: 'CH-1', vehicleNo: 'MH12AB1234' })
  })
})

describe('rate overrides', () => {
  it('needs bills.editRate, keeps the saved default on the line, and never touches the product', async () => {
    const { A, P, cust, bill, h } = await world()
    const c = await cust(A)
    const body = { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.cement.id, qtyMilli: 2000, appliedRatePaise: 40000 }] }
    const denied = await bill(A, A.agents.biller, body)
    expect(denied.status).toBe(403)
    expect(denied.body.error.message).toMatch(/permission to change the rate/)
    const same = await bill(A, A.agents.biller, { ...body, items: [{ productId: P.cement.id, qtyMilli: 1000, appliedRatePaise: 42000 }] })
    expect(same.status).toBe(201) // the same as the saved rate is not an override
    const ok = await bill(A, A.agents.billerFull, body)
    expect(ok.body.data.items[0]).toMatchObject({ defaultRatePaise: 42000, appliedRatePaise: 40000, taxablePaise: 80000 })
    expect(h.repos.state.products.find((p) => p.id === P.cement.id).sellingRatePaise).toBe(42000)
    expect((await bill(A, A.agents.owner ?? A.agents.billerFull, { ...body, items: [{ productId: P.cement.id, qtyMilli: 1000 }] })).body.data.items[0].appliedRatePaise).toBe(42000) // defaults to the saved rate
  })
})

describe('who and what a bill may refer to', () => {
  it('refuses customers and products of another business, inactive ones, and unknown ids', async () => {
    const { A, B, P, cust, bill, mk, h } = await world()
    const mine = await cust(A); const theirs = await cust(B)
    const theirProduct = await mk(B, 'Their Item', {})
    const ok = { invoiceType: 'NON_GST', items: [{ productId: P.cement.id, qtyMilli: 1000 }] }
    const r1 = await bill(A, A.agents.billerFull, { ...ok, customerId: theirs.id })
    expect(r1.status).toBe(400); expect(r1.body.error.fields.customerId).toBeTruthy()
    const r2 = await bill(A, A.agents.billerFull, { ...ok, customerId: mine.id, items: [{ productId: theirProduct.id, qtyMilli: 1000 }] })
    expect(r2.status).toBe(400); expect(r2.body.error.fields['items.0.productId']).toBeTruthy()
    expect((await bill(A, A.agents.billerFull, { ...ok, customerId: 'e'.repeat(24) })).status).toBe(400)
    await A.call(A.owner, 'post', `/customers/${mine.id}/deactivate`, {})
    expect((await bill(A, A.agents.billerFull, { ...ok, customerId: mine.id })).body.error.fields.customerId).toMatch(/inactive/)
    await A.call(A.owner, 'post', `/customers/${mine.id}/reactivate`, {})
    await A.call(A.owner, 'post', `/products/${P.cement.id}/deactivate`, {})
    expect((await bill(A, A.agents.billerFull, { ...ok, customerId: mine.id })).body.error.fields['items.0.productId']).toMatch(/no longer active/)
    await A.call(A.owner, 'post', `/products/${P.cement.id}/reactivate`, {})
    await A.call(A.owner, 'post', `/categories/${h.repos.state.categories.find((c) => c.businessId === A.business.id).id}/deactivate`, {})
    expect((await bill(A, A.agents.billerFull, { ...ok, customerId: mine.id })).body.error.fields['items.0.productId']).toMatch(/no longer active/)
    expect(h.repos.state.bills).toHaveLength(0)
  })
  it('reports every line problem at once', async () => {
    const { A, P, cust, bill } = await world()
    const c = await cust(A)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: [{ productId: P.plain.id, qtyMilli: 1000 }, { productId: P.cement.id, qtyMilli: 1500 }, { productId: 'f'.repeat(24), qtyMilli: 1000 }] })
    expect(Object.keys(r.body.error.fields).sort()).toEqual(['items.0.gstRate', 'items.1.qtyMilli', 'items.2.productId'])
  })
  it('creates a new customer with the bill, and needs the customers permission to do so', async () => {
    const { A, bill, items3, h } = await world()
    const newCustomer = { name: 'Walk In Buyer', mobile: '+91 90000 12345', gstin: '24ABCDE1234F1Z5' }
    expect((await bill(A, A.agents.biller, { invoiceType: 'GST', newCustomer, items: items3 })).status).toBe(403)
    expect(h.repos.state.customers).toHaveLength(0)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'GST', newCustomer, items: items3 })
    expect(r.status).toBe(201)
    expect(r.body.data).toMatchObject({ supplyType: 'INTER', placeOfSupply: { stateCode: '24' }, customerSnapshot: { name: 'Walk In Buyer', mobile: '9000012345' } })
    expect(h.repos.state.customers).toHaveLength(1)
    const dup = await bill(A, A.agents.billerFull, { invoiceType: 'GST', newCustomer: { name: 'Again', mobile: '9000012345' }, items: items3 })
    expect(dup.status).toBe(409); expect(dup.body.error.code).toBe('DUPLICATE_CUSTOMER')
  })
})

describe('idempotent creation', () => {
  it('needs the Idempotency-Key, and the same key never makes two bills', async () => {
    const { A, cust, bill, items3, h } = await world()
    const c = await cust(A)
    const body = { invoiceType: 'GST', customerId: c.id, items: items3 }
    expect((await A.agents.billerFull.post('/api/v1/bills').set(HDR).send(body)).status).toBe(400)
    expect((await bill(A, A.agents.billerFull, body, 'short')).status).toBe(400)
    const key = KEY()
    const one = await bill(A, A.agents.billerFull, body, key)
    const two = await bill(A, A.agents.billerFull, { items: items3, customerId: c.id, invoiceType: 'GST' }, key)
    expect([one.status, two.status]).toEqual([201, 200])
    expect(two.headers['idempotent-replayed']).toBe('true')
    expect(two.body.data.id).toBe(one.body.data.id)
    expect(h.repos.state.bills).toHaveLength(1)
    const changed = await bill(A, A.agents.billerFull, { ...body, items: [items3[0]] }, key)
    expect(changed.status).toBe(409); expect(changed.body.error.code).toBe('IDEMPOTENCY_MISMATCH')
  })
  it('five identical requests at once make one bill, and the same key in two businesses is two bills', async () => {
    const { A, B, cust, bill, items3, h } = await world()
    const c = await cust(A); const cb = await cust(B)
    const key = KEY()
    const rs = await Promise.all(Array.from({ length: 5 }, () => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: items3 }, key)))
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    expect(rs.filter((r) => r.status === 200)).toHaveLength(4)
    expect(h.repos.state.bills).toHaveLength(1)
    const pb = (await B.call(B.owner, 'post', '/products', { categoryId: (await B.call(B.owner, 'post', '/categories', { name: 'Gen' })).body.data.id, name: 'Item', unit: 'Nos', sellingRatePaise: 500 })).body.data
    expect((await bill(B, B.owner, { invoiceType: 'NON_GST', customerId: cb.id, items: [{ productId: pb.id, qtyMilli: 1000 }] }, key)).status).toBe(201)
  })
})

describe('invoice numbers', () => {
  it('are unique and gap-free across 15 simultaneous bills, and each business counts separately', async () => {
    const { A, B, P, cust, bill, h } = await world()
    const c = await cust(A); const cb = await cust(B)
    const rs = await Promise.all(Array.from({ length: 15 }, () => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })))
    expect(rs.every((r) => r.status === 201)).toBe(true)
    const nums = rs.map((r) => r.body.data.number).sort()
    expect(nums).toEqual(Array.from({ length: 15 }, (_, i) => `ST-${String(i + 1).padStart(4, '0')}`))
    const pb = (await B.call(B.owner, 'post', '/products', { categoryId: (await B.call(B.owner, 'post', '/categories', { name: 'Gen' })).body.data.id, name: 'Item', unit: 'Nos', sellingRatePaise: 500 })).body.data
    expect((await bill(B, B.owner, { invoiceType: 'NON_GST', customerId: cb.id, items: [{ productId: pb.id, qtyMilli: 1000 }] })).body.data.number).toBe('BB-0001')
    expect(h.repos.state.bills.filter((b) => b.businessId === A.business.id)).toHaveLength(15)
  })
  it('are not used up by a bill that fails', async () => {
    const { A, P, cust, bill, addStock, h } = await world()
    A.business.inventory = { enabled: true }
    const c = await cust(A)
    await addStock(A, P.steel.id, 5000)
    const fail = await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 9000 }] })
    expect(fail.status).toBe(409)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })).body.data.number).toBe('ST-0001')
    expect(h.repos.state.bills).toHaveLength(1)
  })
  it('follow the business invoice prefix', async () => {
    const { A, P, cust, bill } = await world()
    A.business.invoice = { ...A.business.invoice, prefix: 'SARTHAK' }
    const c = await cust(A)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })).body.data.number).toBe('SARTHAK-0001')
  })
})

describe('stock and bills together', () => {
  it('takes stock only for businesses that track it, in the same step as the bill', async () => {
    const { A, P, cust, bill, addStock, qty, h } = await world()
    const c = await cust(A)
    await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })
    expect(h.repos.state.stockMovements).toHaveLength(0) // inventory off: billing works without any stock
    A.business.inventory = { enabled: true }
    await addStock(A, P.steel.id, 20_000); await addStock(A, P.cement.id, 5000)
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 2500 }, { productId: P.cement.id, qtyMilli: 3000 }] })
    expect(r.status).toBe(201)
    expect([qty(A, P.steel.id), qty(A, P.cement.id)]).toEqual([17_500, 2000])
    const sales = h.repos.state.stockMovements.filter((m) => m.type === 'SALE')
    expect(sales.map((m) => [m.refType, m.refId, m.deltaMilli].join('|')).sort()).toEqual([`BILL|${r.body.data.id}|-2500`, `BILL|${r.body.data.id}|-3000`])
  })
  it('refuses a short bill, says which product is short, and leaves nothing behind', async () => {
    const { A, P, cust, bill, addStock, qty, h } = await world()
    A.business.inventory = { enabled: true }
    await addStock(A, P.steel.id, 20_000); await addStock(A, P.cement.id, 1000)
    const before = h.repos.state.stockMovements.length
    const r = await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', newCustomer: { name: 'Fresh Buyer', mobile: '9111122222' }, items: [{ productId: P.steel.id, qtyMilli: 2500 }, { productId: P.cement.id, qtyMilli: 3000 }] })
    expect(r.status).toBe(409)
    expect(r.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', fields: { name: 'Cement', availableMilli: 1000, requestedMilli: 3000 } })
    expect([qty(A, P.steel.id), qty(A, P.cement.id)]).toEqual([20_000, 1000])
    expect(h.repos.state.bills).toHaveLength(0)
    expect(h.repos.state.customers).toHaveLength(0) // the new customer was rolled back too
    expect(h.repos.state.stockMovements).toHaveLength(before)
    expect(h.repos.state.audit.filter((e) => e.action === 'bill.create' || e.action === 'customer.create')).toHaveLength(0)
  })
  it('never oversells: 8 simultaneous bills for 1 unit each against 5 in stock make exactly 5 bills', async () => {
    const { A, P, cust, bill, addStock, qty, h } = await world()
    A.business.inventory = { enabled: true }
    const c = await cust(A)
    await addStock(A, P.cement.id, 5000)
    const rs = await Promise.all(Array.from({ length: 8 }, () => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.cement.id, qtyMilli: 1000 }] })))
    expect(rs.filter((r) => r.status === 201)).toHaveLength(5)
    expect(rs.filter((r) => r.status === 409 && r.body.error.code === 'INSUFFICIENT_STOCK')).toHaveLength(3)
    expect(qty(A, P.cement.id)).toBe(0)
    expect(h.repos.state.bills).toHaveLength(5)
    expect(h.repos.state.bills.map((b) => b.number).sort()).toEqual(['ST-0001', 'ST-0002', 'ST-0003', 'ST-0004', 'ST-0005']) // the failed ones gave their numbers back
  })
  it('allows selling below zero only when the owner allows negative stock', async () => {
    const { A, P, cust, bill, qty } = await world()
    A.business.inventory = { enabled: true, allowNegativeStock: true }
    const c = await cust(A)
    expect((await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.cement.id, qtyMilli: 2000 }] })).status).toBe(201)
    expect(qty(A, P.cement.id)).toBe(-2000)
  })
})

describe('voiding a bill', () => {
  async function made(extra = {}) {
    const w = await world(extra)
    w.A.business.inventory = { enabled: true }
    const c = await w.cust(w.A)
    await w.addStock(w.A, w.P.cement.id, 10_000)
    const b = (await w.bill(w.A, w.A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: [{ productId: w.P.cement.id, qtyMilli: 4000 }] })).body.data
    return { ...w, b }
  }
  const voidIt = (A, agent, id, body = { reason: 'Wrong customer' }) => agent.post(`/api/v1/bills/${id}/void`).set(HDR).send(body)
  it('puts the stock back with new rows, keeps the number, and keeps the bill visible as VOID', async () => {
    const { A, P, b, qty, h } = await made()
    expect(qty(A, P.cement.id)).toBe(6000)
    const r = await voidIt(A, A.agents.voider, b.id)
    expect(r.status).toBe(200)
    expect(r.body.data).toMatchObject({ status: 'VOID', number: b.number, voidReason: 'Wrong customer', totalPaise: b.totalPaise })
    expect(qty(A, P.cement.id)).toBe(10_000)
    expect(h.repos.state.stockMovements.filter((m) => m.refId === b.id).map((m) => m.type).sort()).toEqual(['SALE', 'VOID_RETURN'])
    const inv = (await get(A, A.owner, `/bills/${b.id}/invoice-data`)).body.data
    expect(inv).toMatchObject({ status: 'VOID', voided: { reason: 'Wrong customer' }, number: b.number })
    expect(inv.items).toHaveLength(1)
    expect((await get(A, A.owner, '/bills?status=VOID')).body.meta.total).toBe(1)
  })
  it('needs bills.void and a reason, and cannot be done twice', async () => {
    const { A, b } = await made()
    expect((await voidIt(A, A.agents.billerFull, b.id)).status).toBe(403)
    expect((await voidIt(A, A.agents.biller, b.id)).status).toBe(403)
    for (const bad of [{}, { reason: '' }, { reason: 'ab' }, { reason: 'x'.repeat(201) }, { reason: 'Fine reason', extra: 1 }]) expect((await voidIt(A, A.agents.voider, b.id, bad)).status).toBe(400)
    expect((await voidIt(A, A.agents.voider, b.id)).status).toBe(200)
    expect((await voidIt(A, A.agents.voider, b.id)).body.error.message).toMatch(/already void/)
  })
  it('is refused once money has been paid, and the bill is left alone', async () => {
    const { A, b, h, qty, P } = await made()
    h.repos.state.bills.find((x) => x.id === b.id).paidPaise = 100 // Phase 26 payments will set this
    const r = await voidIt(A, A.agents.voider, b.id)
    expect(r.status).toBe(409)
    expect(r.body.error.message).toMatch(/payments/)
    expect(h.repos.state.bills.find((x) => x.id === b.id).status).toBe('FINAL')
    expect(qty(A, P.cement.id)).toBe(6000)
  })
  it('still puts stock back if stock tracking was switched off after the sale', async () => {
    const { A, b, qty, P } = await made()
    A.business.inventory = { enabled: false }
    await voidIt(A, A.agents.voider, b.id)
    expect(qty(A, P.cement.id)).toBe(10_000)
  })
  it('cannot void another business bill, and cannot void when the subscription is read-only', async () => {
    const { A, B, b } = await made()
    expect((await voidIt(B, B.owner, b.id)).status).toBe(404)
    const h = await createHarness()
    const R = await tenantOf(h, 'r', { sub: { expiresAt: new Date(h.time.t - 60 * 86_400_000), graceUntil: new Date(h.time.t - 50 * 86_400_000) } })
    expect((await voidIt(R, R.owner, 'a'.repeat(24))).body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    void A
  })
})

describe('reading bills', () => {
  async function seeded() {
    const w = await world()
    const { A, P, cust, bill } = w
    const c1 = await cust(A, { name: 'Anil Traders', mobile: '9000011111' }); const c2 = await cust(A, { name: 'Bharat Hardware', mobile: '9000022222', stateCode: '24' })
    const mk = (c, over = {}) => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }], ...over }).then((r) => r.body.data)
    const b1 = await mk(c1, { date: '2026-11-05' }); const b2 = await mk(c2, { invoiceType: 'GST', date: '2026-12-10' }); const b3 = await mk(c1, { date: '2026-12-20' })
    await A.agents.voider.post(`/api/v1/bills/${b3.id}/void`).set(HDR).send({ reason: 'Duplicate entry' })
    return { ...w, c1, c2, b1, b2, b3 }
  }
  const nums = (r) => r.body.data.map((b) => b.number)
  it('lists newest first without line items, with totals, paging and sorting', async () => {
    const { A } = await seeded()
    const all = await get(A, A.owner, '/bills')
    expect(nums(all)).toEqual(['ST-0003', 'ST-0002', 'ST-0001'])
    expect(all.body.meta.total).toBe(3)
    expect(all.body.data[0]).toMatchObject({ customer: { name: 'Anil Traders', mobile: '9000011111' }, status: 'VOID', paymentStatus: 'UNPAID', totalPaise: 6550, duePaise: 6550, itemCount: 1 })
    expect(all.body.data[0].items).toBeUndefined()
    expect(nums(await get(A, A.owner, '/bills?sort=oldest'))).toEqual(['ST-0001', 'ST-0002', 'ST-0003'])
    expect(nums(await get(A, A.owner, '/bills?pageSize=2&page=2'))).toEqual(['ST-0001'])
  })
  it('searches and filters', async () => {
    const { A, c1 } = await seeded()
    expect(nums(await get(A, A.owner, '/bills?search=st-0002'))).toEqual(['ST-0002'])
    expect(nums(await get(A, A.owner, '/bills?search=bharat'))).toEqual(['ST-0002'])
    expect(nums(await get(A, A.owner, '/bills?search=9000011'))).toEqual(['ST-0003', 'ST-0001'])
    expect((await get(A, A.owner, '/bills?search=.*')).body.data).toEqual([])
    expect(nums(await get(A, A.owner, '/bills?status=FINAL'))).toEqual(['ST-0002', 'ST-0001'])
    expect(nums(await get(A, A.owner, '/bills?invoiceType=GST'))).toEqual(['ST-0002'])
    expect(nums(await get(A, A.owner, '/bills?paymentStatus=PAID'))).toEqual([])
    expect(nums(await get(A, A.owner, `/bills?customerId=${c1.id}`))).toEqual(['ST-0003', 'ST-0001'])
    expect(nums(await get(A, A.owner, '/bills?from=2026-12-01&to=2026-12-15'))).toEqual(['ST-0002'])
    expect(nums(await get(A, A.owner, '/bills?from=2026-12-10'))).toEqual(['ST-0003', 'ST-0002'])
    for (const bad of ['status=DONE', 'paymentStatus=x', 'from=2026-12-15&to=2026-12-01', 'from=nope', 'pageSize=500', 'x=1', 'customerId=abc', 'search[$ne]=1']) expect((await get(A, A.owner, `/bills?${bad}`)).status, bad).toBe(400)
  })
  it('gives the printed invoice everything it needs from the saved bill', async () => {
    const { A, b2 } = await seeded()
    const inv = (await get(A, A.owner, `/bills/${b2.id}/invoice-data`)).body.data
    expect(inv).toMatchObject({ number: 'ST-0002', invoiceType: 'GST', status: 'FINAL', paymentStatus: 'UNPAID', supplyType: 'INTER', amountInWords: 'Rupees Sixty Eight and Seventy Eight Paise Only', totals: { subtotalPaise: 6550, taxTotalPaise: 328, totalPaise: 6878, paidPaise: 0, duePaise: 6878 } })
    expect(inv.items[0]).toMatchObject({ gstPercent: 5, hsnSnapshot: '7214', igstPaise: 328 })
    expect(inv.taxSummary).toEqual([{ rateBp: 500, ratePercent: 5, taxablePaise: 6550, cgstPaise: 0, sgstPaise: 0, igstPaise: 328, taxPaise: 328 }])
    expect(inv.seller).toMatchObject({ gstin: GSTIN, bank: { accountMasked: 'XXXXXXXX1234' }, proprietor: 'Demo Proprietor' })
    expect(JSON.stringify(inv)).not.toMatch(/accountNumber|passwordHash|idempotency|requestHash|businessId/)
  })
  it('is open only to people who bill, take payments, void or run reports', async () => {
    const { A, b1 } = await seeded()
    for (const agent of [A.agents.biller, A.agents.voider, A.agents.reporter, A.agents.billerFull, A.owner]) {
      for (const url of ['/bills', `/bills/${b1.id}`, `/bills/${b1.id}/invoice-data`]) expect((await get(A, agent, url)).status, url).toBe(200)
    }
    for (const agent of [A.agents.viewer, A.agents.manage, A.agents.tax]) {
      for (const url of ['/bills', `/bills/${b1.id}`, `/bills/${b1.id}/invoice-data`]) expect((await get(A, agent, url)).status, url).toBe(403)
    }
    expect((await A.agents.reporter.post('/api/v1/bills').set(HDR).set('Idempotency-Key', KEY()).send({})).status).toBe(403)
  })
})

describe('tenant isolation for bills', () => {
  it('Tenant A cannot read or void Tenant B bills, and gets the same answer as for a missing id', async () => {
    const { A, B, cust, bill, mk } = await world()
    const cb = await cust(B); const pb = await mk(B, 'B Item', { unit: 'Nos', sellingRatePaise: 500 })
    const theirs = (await bill(B, B.owner, { invoiceType: 'NON_GST', customerId: cb.id, items: [{ productId: pb.id, qtyMilli: 1000 }] })).body.data
    const missing = 'f'.repeat(24)
    for (const suffix of ['', '/invoice-data']) {
      const a = await get(A, A.owner, `/bills/${theirs.id}${suffix}`); const m = await get(A, A.owner, `/bills/${missing}${suffix}`)
      expect(a.status).toBe(404)
      expect({ ...a.body.error, requestId: 0 }).toEqual({ ...m.body.error, requestId: 0 })
    }
    expect((await A.agents.voider.post(`/api/v1/bills/${theirs.id}/void`).set(HDR).send({ reason: 'Hostile void' })).status).toBe(404)
    for (const bad of ['abc', '%7B%22%24ne%22%3Anull%7D']) expect((await get(A, A.owner, `/bills/${bad}`)).status).toBe(404)
  })
  it('lists, searches and summaries never include another business', async () => {
    const { A, B, P, cust, bill, mk } = await world()
    const ca = await cust(A); const cb = await cust(B, { name: 'Beta Buyer', mobile: '9555500000' }); const pb = await mk(B, 'B Item', { unit: 'Nos', sellingRatePaise: 500 })
    await bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: ca.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })
    await bill(B, B.owner, { invoiceType: 'NON_GST', customerId: cb.id, items: [{ productId: pb.id, qtyMilli: 1000 }] })
    expect((await get(A, A.owner, '/bills')).body.data.map((b) => b.customer.name)).toEqual(['Ramesh Builders'])
    expect((await get(A, A.owner, '/bills?search=beta')).body.data).toEqual([])
    expect((await get(A, A.owner, '/bills?search=9555500')).body.data).toEqual([])
    expect((await get(A, A.owner, `/bills?customerId=${cb.id}`)).body.data).toEqual([])
    expect((await get(A, A.owner, `/customers/${ca.id}`)).body.data.summary).toMatchObject({ billCount: 1, totalBilledPaise: 6550, source: 'BILLS' })
  })
})

describe('plan limits, audit and other modules', () => {
  it('stops at the monthly bill limit; voiding does not give the quota back; a new month starts again', async () => {
    const { A, P, cust, bill, h } = await world({ A: { plan: { limits: { maxProducts: 100, maxStaff: 5, maxBillsPerMonth: 2, maxImageStorageMb: 50 } } } })
    const c = await cust(A)
    const one = () => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })
    const first = (await one()).body.data
    expect((await one()).status).toBe(201)
    const third = await one()
    expect(third.status).toBe(403); expect(third.body.error.code).toBe('PLAN_LIMIT_REACHED')
    await A.agents.voider.post(`/api/v1/bills/${first.id}/void`).set(HDR).send({ reason: 'Mistake entry' })
    expect((await one()).status).toBe(403)
    h.time.t += 32 * 86_400_000 // sessions are older than 12 hours now, so sign in again
    const later = h.agent(); await h.login(later, 'billerfull-a@demo.invalid')
    const r = await bill(A, later, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: P.steel.id, qtyMilli: 1000 }] })
    expect(r.status).toBe(201)
    expect(r.body.data.number).toBe('ST-0003')
  })
  it('is read-only when the subscription has ended', async () => {
    const h = await createHarness()
    const A = await tenantOf(h, 'a', { sub: { expiresAt: new Date(h.time.t - 60 * 86_400_000), graceUntil: new Date(h.time.t - 50 * 86_400_000) } })
    const r = await A.owner.post('/api/v1/bills').set(HDR).set('Idempotency-Key', KEY()).send({ invoiceType: 'NON_GST', customerId: 'a'.repeat(24), items: [{ productId: 'b'.repeat(24), qtyMilli: 1000 }] })
    expect(r.status).toBe(403); expect(r.body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await A.owner.get('/api/v1/bills')).status).toBe(200)
  })
  it('stops a product on a bill from being deleted, and feeds Frequently Sold from real bills', async () => {
    const { A, P, cust, bill } = await world()
    const c = await cust(A)
    const one = (id) => bill(A, A.agents.billerFull, { invoiceType: 'NON_GST', customerId: c.id, items: [{ productId: id, qtyMilli: 1000 }] })
    await one(P.steel.id); await one(P.steel.id); await one(P.nails.id)
    const del = await A.call(A.owner, 'delete', `/products/${P.steel.id}`)
    expect(del.status).toBe(409); expect(del.body.error.code).toBe('IN_USE')
    expect((await A.call(A.owner, 'delete', `/products/${P.plain.id}`)).status).toBe(200)
    const fs = (await A.owner.get('/api/v1/products/frequently-sold')).body
    expect(fs.meta.source).toBe('BILLS')
    expect(fs.data.map((p) => p.name)).toEqual(['Steel']) // nails is on only one bill: below the minimum of two
  })
  it('audits bill creation and voiding without names, numbers or amounts', async () => {
    const { A, cust, bill, items3, h } = await world()
    const c = await cust(A, { name: 'Private Person', mobile: '9222200000' })
    const b = (await bill(A, A.agents.billerFull, { invoiceType: 'GST', customerId: c.id, items: items3 })).body.data
    await A.agents.voider.post(`/api/v1/bills/${b.id}/void`).set(HDR).send({ reason: 'Secret reason text' })
    const entries = h.repos.state.audit.filter((e) => e.action.startsWith('bill.'))
    expect(entries.map((e) => e.action)).toEqual(['bill.create', 'bill.void'])
    expect(entries[0].metadata).toEqual({ invoiceType: 'GST', itemCount: 3, newCustomer: false })
    expect(JSON.stringify(entries)).not.toMatch(/Private Person|9222200|Secret reason|184774|ST-0001/)
  })
})

describe('saved bills cannot be changed or deleted', () => {
  it('marks every issued field immutable and refuses deletes', async () => {
    const frozen = ['number', 'numberSeq', 'series', 'date', 'invoiceType', 'customerId', 'customerSnapshot', 'sellerSnapshot', 'placeOfSupply', 'supplyType', 'items', 'taxSummary', 'subtotalPaise', 'taxTotalPaise', 'totalPaise', 'roundingRule', 'createdBy', 'transportName', 'challanNo', 'vehicleNo', 'paymentDueDate', 'itemCount']
    for (const path of frozen) expect(Bill.schema.path(path).options.immutable, path).toBe(true)
    for (const path of ['status', 'paidPaise', 'duePaise', 'paymentStatus', 'voidedAt', 'voidReason', 'version']) expect(Bill.schema.path(path).options.immutable, path).toBeFalsy()
    const f = { businessId: new mongoose.Types.ObjectId(), _id: new mongoose.Types.ObjectId() }
    await expect(Bill.deleteOne(f)).rejects.toThrow(/cannot be deleted/)
    await expect(Bill.deleteMany(f)).rejects.toThrow(/cannot be deleted/)
    await expect(Bill.findOneAndDelete(f)).rejects.toThrow(/cannot be deleted/)
  })
  it('builds filters that run under mingo and survive sanitizeFilter', () => {
    const docs = [{ number: 'ST-0001', customerSnapshot: { name: 'Anil Traders', mobile: '9000011111' }, status: 'FINAL', date: '2026-11-05' }, { number: 'ST-0002', customerSnapshot: { name: 'Bharat', mobile: '9000022222' }, status: 'VOID', date: '2026-12-10' }]
    const run = (q) => docs.filter((d) => new Query(billFilter(q)).test(d)).map((d) => d.number)
    expect(run({ search: 'anil' })).toEqual(['ST-0001'])
    expect(run({ search: '00022' })).toEqual(['ST-0002'])
    expect(run({ search: 'st-000' })).toEqual(['ST-0001', 'ST-0002'])
    expect(run({ search: '.*' })).toEqual([])
    expect(run({ status: 'VOID' })).toEqual(['ST-0002'])
    expect(run({ from: '2026-12-01' })).toEqual(['ST-0002'])
    mongoose.set('sanitizeFilter', true); mongoose.set('strictQuery', true)
    const id = 'a'.repeat(24)
    const q = Bill.find(trustFilter(tenantFilter(id, billFilter({ search: '9000', status: 'FINAL', paymentStatus: 'UNPAID', invoiceType: 'GST', customerId: id, from: '2026-01-01', to: '2026-12-31' }))))
    q._castConditions()
    expect(q.error()).toBeFalsy()
  })
})
