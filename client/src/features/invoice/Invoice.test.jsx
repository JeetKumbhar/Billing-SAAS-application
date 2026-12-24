import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { addToCart, saveBill } from '../billing/cart.js'
import Invoice from './Invoice.jsx'

const data = createSeed(new Date(2026, 11, 17))

describe('invoice', () => {
  it('shows the ST-0018 reference figures', () => {
    const bill = selectBills(data).find((b) => b.number === 'ST-0018')
    const html = renderToStaticMarkup(<Invoice business={data.business} bill={bill} />)
    const parts = ['ST-0018', 'Rahul Patil', '₹27,500', 'Rupees Twenty Seven Thousand Five Hundred Only', 'Basic Total Rs', 'Grand Total Rs.']
    parts.forEach((part) => expect(html).toContain(part))
    // Payment status is not printed, so later payments never change the document.
    expect(html).not.toContain('Partially Paid')
    expect(html).not.toContain('Balance Due')
  })
})

const TODAY = new Date(2026, 11, 17)
const gstData = () => { const d = createSeed(TODAY); return { ...d, business: { ...d.business, gst: { ...d.business.gst, enabled: true } } } }
const make = (d, extra) => {
  const product = d.products.find((p) => p.name === 'UltraTech Cement')
  const lines = addToCart([], product).map((l) => ({ ...l, qty: '10', challanNo: 'CH-7', vehicleNo: 'MH05 AB 1234', size: '50 kg' }))
  const result = saveBill(d, { customer: { id: 'cus-3' }, date: '2026-12-17', paid: '', method: 'Cash', lines, transportName: 'Demo Transport', paymentDueDate: '2026-12-30', ...extra }, TODAY)
  return selectBills(result.data).find((b) => b.id === result.bill.id)
}
const html = (d, bill) => renderToStaticMarkup(<Invoice business={d.business} bill={bill} />)

describe('offline-style invoice', () => {
  it('GST intra-state shows Tax Invoice, GSTIN, HSN, CGST and SGST but no IGST', () => {
    const d = gstData()
    const out = html(d, make(d, { invoiceType: 'GST', placeOfSupply: '27' }))
    ;['Tax Invoice', 'GST NO.', '27ABCDE1234F1Z5', '2523', 'Add CGST @ 9%', 'Add SGST @ 9%', 'Reverse Charge', 'PAN NO.', 'Challan No.', 'HSN/SAC Code', 'CH-7', 'MH05 AB 1234', '50 kg', 'Demo Transport', 'BANK DETAILS', 'PROPRIETOR', 'Party GST No.'].forEach((t) => expect(out).toContain(t))
    expect(out).not.toContain('IGST')
  })
  it('GST inter-state shows IGST instead of CGST and SGST', () => {
    const d = gstData()
    const out = html(d, make(d, { invoiceType: 'GST', placeOfSupply: '29' }))
    expect(out).toContain('Add IGST @ 18%')
    expect(out).not.toContain('CGST')
    expect(out).not.toContain('SGST')
  })
  it('Non-GST is headed Invoice with no GST rows, GSTIN or HSN', () => {
    const d = gstData()
    const out = html(d, make(d, { invoiceType: 'NON_GST' }))
    expect(out).toContain('aria-label="Invoice"')
    expect(out).not.toContain('Tax Invoice')
    ;['CGST', 'SGST', 'IGST', 'GST NO.', '27ABCDE1234F1Z5', 'Reverse Charge', 'Party GST No.', '2523'].forEach((t) => expect(out).not.toContain(t))
    expect(out).toContain('Basic Total Rs')
    expect(out).toContain('Rupees Four Thousand Two Hundred Only')
  })
  it('uses the business settings, not hardcoded details', () => {
    const d = gstData()
    const bill = make(d, { invoiceType: 'GST' })
    const other = { ...d.business, logo: null }
    const out = html({ ...d, business: other }, bill)
    ;['Rohit Sharma (Demo)', 'BUILDING MATERIAL SUPPLIERS', 'Demo Bank (Sample Branch)', 'XXXXXXXX1234', 'DEMO0001234', '15% interest will be charged'].forEach((t) => expect(out).toContain(t))
  })
  it('keeps the issued business details when Settings change later', () => {
    const d = gstData()
    const bill = make(d, { invoiceType: 'GST' })
    const changed = { ...d.business, name: 'Changed Name', bankName: 'Other Bank', lateInterestClause: '' }
    const out = html({ ...d, business: changed }, bill)
    expect(out).toContain('Sarthak Traders')
    expect(out).toContain('Demo Bank (Sample Branch)')
    expect(out).not.toContain('Other Bank')
  })
  it('does not change when payments are recorded later', () => {
    const d = gstData()
    const bill = make(d, { invoiceType: 'GST' })
    const later = { ...bill, paidPaise: bill.totalPaise, duePaise: 0, status: 'Paid' }
    expect(html(d, later)).toBe(html(d, bill))
  })
  it('leaves out the late-interest clause when it is blank', () => {
    const d = gstData()
    const noClause = { ...d, business: { ...d.business, lateInterestClause: '' } }
    expect(html(noClause, make(noClause, { invoiceType: 'NON_GST' }))).not.toContain('interest')
  })
})
