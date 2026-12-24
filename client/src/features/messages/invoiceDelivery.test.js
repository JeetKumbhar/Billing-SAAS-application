import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { addMissingMessageEvents } from '../../data/store.js'
import { addToCart, saveBill } from '../billing/cart.js'
import { saveSettings } from '../settings/settings.js'
import { INVOICE_QUEUED, eventsForBill, queueInvoiceDocument } from './invoiceDelivery.js'

const TODAY = new Date(2026, 11, 17)
const withSetting = (on, data = createSeed(TODAY)) => ({ ...data, business: { ...data.business, autoInvoiceDemo: on } })
const input = (data, extra = {}) => ({
  customer: { id: 'cus-2' }, date: '2026-12-17', paid: '', method: 'Cash',
  lines: addToCart([], data.products[0]).map((l) => ({ ...l, qty: '2' })), ...extra,
})

describe('simulated invoice delivery', () => {
  it('is off by default and records nothing', () => {
    const data = createSeed(TODAY)
    expect(data.business.autoInvoiceDemo).toBe(false)
    const { data: next } = saveBill(data, input(data), TODAY)
    expect(next.messageEvents.length).toBe(0)
  })
  it('queues one event with the document name when on', () => {
    const data = withSetting(true)
    const { data: next, bill } = saveBill(data, input(data), TODAY)
    const events = eventsForBill(next, bill.id)
    expect(events.length).toBe(1)
    expect(events[0].state).toBe(INVOICE_QUEUED)
    expect(events[0].state).toBe('Demo queued')
    expect(events[0].documentName).toBe(`Invoice-${bill.number}.pdf`)
    expect(events[0].mobile).toBe(data.customers[1].mobile)
    expect(JSON.stringify(events[0]).includes('Sent')).toBe(false)
  })
  it('works for a new customer saved with the bill', () => {
    const data = withSetting(true)
    const { data: next, bill } = saveBill(data, input(data, { customer: { draft: { name: 'Z', mobile: '+91 98765 00003', address: '' } } }), TODAY)
    expect(eventsForBill(next, bill.id)[0].mobile).toBe('+91 98765 00003')
  })
  it('skips customers without an eligible mobile number', () => {
    const data = withSetting(true)
    const broken = { ...data, customers: data.customers.map((c) => (c.id === 'cus-2' ? { ...c, mobile: 'n/a' } : c)) }
    const { data: next, bill } = saveBill(broken, input(broken), TODAY)
    expect(next.bills.some((b) => b.id === bill.id)).toBe(true)
    expect(next.messageEvents.length).toBe(0)
  })
  it('a failure in the simulation never undoes the bill or the stock deduction', () => {
    const data = withSetting(true)
    const bad = { ...data, messageEvents: { broken: true } }
    const stock = data.products[0].stockQty
    const { data: next, bill } = saveBill(bad, input(bad), TODAY)
    expect(next.bills.some((b) => b.id === bill.id)).toBe(true)
    expect(next.products[0].stockQty).toBe(stock - 2)
    expect(queueInvoiceDocument(bad, bill)).toBe(bad)
  })
  it('failed bill saves queue nothing', () => {
    const data = withSetting(true)
    expect(saveBill(data, input(data, { customer: null }), TODAY).errors.customer.length > 0).toBe(true)
    expect(data.messageEvents.length).toBe(0)
  })
  it('the setting is independent of GST and saved from Settings', () => {
    const data = createSeed(TODAY)
    const on = saveSettings(data, { ...data.business, autoInvoiceDemo: true }).data
    expect(on.business.autoInvoiceDemo).toBe(true)
    expect(on.business.gst.enabled).toBe(false)
    expect(saveSettings(on, { ...on.business, autoInvoiceDemo: false }).data.business.autoInvoiceDemo).toBe(false)
  })
  it('upgrades old saved data', () => {
    const data = createSeed(TODAY)
    const old = { ...data, business: (({ autoInvoiceDemo, ...r }) => r)(data.business) }
    delete old.messageEvents
    const up = addMissingMessageEvents(old)
    expect(up.messageEvents).toEqual([])
    expect(up.business.autoInvoiceDemo).toBe(false)
    expect(addMissingMessageEvents(up)).toBe(up)
  })
})
