import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { addToCart, cartTotal, qtyError, saveBill } from './cart.js'
import { frequentlySold } from './frequentlySold.js'

const TODAY = new Date(2026, 11, 17)
const data = createSeed(TODAY)
const lines = addToCart(addToCart([], data.products[0]), data.products[0])
const input = { customer: { id: 'cus-1' }, lines, date: '2026-12-17', paid: '500', method: 'Cash' }

describe('cart', () => {
  it('merges repeat adds and totals the lines', () => {
    expect(lines.length).toBe(1)
    expect(cartTotal(lines)).toBe(84000)
  })

  it('checks quantities by unit', () => {
    expect(Boolean(qtyError({ qty: '1.5', unit: 'Bag' }))).toBe(true)
    expect(qtyError({ qty: '1.5', unit: 'Ton' })).toBe(null)
    expect(Boolean(qtyError({ qty: '0', unit: 'Ton' }))).toBe(true)
  })
})

describe('saving a bill', () => {
  it('saves a partial payment with the next number', () => {
    const { data: next, bill } = saveBill(data, input, TODAY)
    const saved = selectBills(next).find((b) => b.id === bill.id)
    expect(saved.number).toBe('ST-0031')
    expect(saved.duePaise).toBe(34000)
    expect(saved.status).toBe('Partially Paid')
  })

  it('adds a draft customer only when the bill is valid', () => {
    const customer = { draft: { name: 'New', mobile: '9999912345' } }
    expect(saveBill(data, { ...input, customer, lines: [] }, TODAY).data).toBe(undefined)
    expect(saveBill(data, { ...input, customer }, TODAY).data.customers.length).toBe(7)
  })

  it('rejects over-payment, future dates and inactive categories', () => {
    expect(Boolean(saveBill(data, { ...input, paid: '841' }, TODAY).errors.paid)).toBe(true)
    expect(Boolean(saveBill(data, { ...input, date: '2026-12-18' }, TODAY).errors.date)).toBe(true)
    const off = { ...data, categories: data.categories.map((c) => ({ ...c, active: false })) }
    expect(Boolean(saveBill(off, input, TODAY).errors.lines)).toBe(true)
  })
})

describe('frequently sold', () => {
  it('ranks recent bills and ignores cancelled ones', () => {
    expect(frequentlySold(data, TODAY).length).toBe(4)
    const cancelled = { ...data, bills: data.bills.map((b) => ({ ...b, status: 'cancelled' })) }
    expect(frequentlySold(cancelled, TODAY)).toEqual([])
  })
})
