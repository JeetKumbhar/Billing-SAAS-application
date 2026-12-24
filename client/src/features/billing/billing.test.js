import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { saveProduct } from '../products/catalog.js'
import { addToCart, appliedRate, cartItems, cartTotal, isOverridden, qtyError, rateError, resetLineRate, saveBill, setLineRate } from './cart.js'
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

describe('bill-line rates', () => {
  const [a, b] = data.products
  const two = addToCart(addToCart([], a), b)

  it('starts each line at the product saved rate', () => {
    expect(two[0].rate).toBe('420')
    expect(two[0].defaultRatePaise).toBe(a.ratePaise)
    expect(two.some(isOverridden)).toBe(false)
    expect(cartTotal(two)).toBe(a.ratePaise + b.ratePaise)
  })

  it('changes only the edited line and recalculates the total', () => {
    const edited = setLineRate(two, a.id, '400')
    expect(isOverridden(edited[0])).toBe(true)
    expect(isOverridden(edited[1])).toBe(false)
    expect(edited[1].rate).toBe(two[1].rate)
    expect(cartTotal(edited)).toBe(40000 + b.ratePaise)
    expect(cartTotal(setLineRate(two, a.id, '999.5'))).toBe(99950 + b.ratePaise)
  })

  it('resets a line to the saved rate, and keeps a custom rate when the product is added again', () => {
    const edited = setLineRate(two, a.id, '400')
    expect(resetLineRate(edited, a.id)).toEqual(two)
    const again = addToCart(edited, a)
    expect(again[0].rate).toBe('400')
    expect(again[0].qty).toBe('2')
  })

  it('accepts only a positive rate with up to 2 decimals', () => {
    for (const bad of ['', ' ', '0', '0.00', '-5', 'abc', '10.123', '1e3', '12,5', '99999999']) expect(Boolean(rateError({ rate: bad }))).toBe(true)
    for (const good of ['1', '410.5', '0.01', ' 350 ', '9999999.99']) expect(rateError({ rate: good })).toBe(null)
    expect(appliedRate({ rate: '410.5' })).toBe(41050)
    expect(appliedRate({ rate: 'x' })).toBe(null)
  })

  it('ignores lines with an invalid rate in the total and blocks saving', () => {
    const broken = setLineRate(two, a.id, '')
    expect(cartTotal(broken)).toBe(b.ratePaise)
    const result = saveBill(data, { ...input, lines: broken }, TODAY)
    expect(result.data).toBe(undefined)
    expect(result.errors.lines).toContain('rates')
  })

  it('saves the applied rate and its default on the bill item, and never changes the product', () => {
    const edited = setLineRate(two, a.id, '400')
    const { data: next, bill } = saveBill(data, { ...input, lines: edited, paid: '0' }, TODAY)
    expect(bill.items[0]).toEqual({ productId: a.id, name: a.name, unit: a.unit, qty: 1, ratePaise: 40000, defaultRatePaise: a.ratePaise })
    expect(bill.items[1].ratePaise).toBe(b.ratePaise)
    // Selling rates and details are untouched; only on-hand stock moves because the bill sold items.
    const noStock = (rows) => rows.map(({ stockQty, ...rest }) => rest)
    expect(noStock(next.products)).toEqual(noStock(data.products))
    const saved = selectBills(next).find((x) => x.id === bill.id)
    expect(saved.totalPaise).toBe(40000 + b.ratePaise)
    expect(saved.duePaise).toBe(40000 + b.ratePaise)
  })

  it('keeps the saved bill unchanged when the product rate changes later', () => {
    const edited = setLineRate(two, a.id, '400')
    const { data: next, bill } = saveBill(data, { ...input, lines: edited }, TODAY)
    const repriced = saveProduct(next, { id: a.id, name: a.name, categoryId: a.categoryId, unit: a.unit, rate: '500', active: true }).data
    expect(repriced.products[0].ratePaise).toBe(50000)
    expect(repriced.bills.find((x) => x.id === bill.id).items[0].ratePaise).toBe(40000)
  })

  it('allows a rate above the saved rate, and bills seeded before this feature still work', () => {
    expect(cartItems(setLineRate(two, a.id, '450'))[0].ratePaise).toBe(45000)
    expect(selectBills(data).find((x) => x.number === 'ST-0018').totalPaise).toBe(2750000)
  })
})
