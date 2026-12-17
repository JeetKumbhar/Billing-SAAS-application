// Cart and bill-saving rules. Cart quantities are kept as typed text.
import { billTotal } from '../../lib/billing.js'
import { toISODate } from '../../lib/dates.js'
import { toPaise } from '../../lib/money.js'
import { saveCustomer } from '../customers/customers.js'
import { sellableProducts } from './frequentlySold.js'

const WHOLE_UNITS = ['Bag', 'Pc']

export function addToCart(lines, product) {
  if (lines.some((line) => line.productId === product.id)) {
    return lines.map((line) => (line.productId === product.id ? { ...line, qty: String((Number(line.qty) || 0) + 1) } : line))
  }
  const { id: productId, name, unit, ratePaise } = product
  return [...lines, { productId, name, unit, ratePaise, qty: '1' }]
}

export function qtyError({ qty, unit }) {
  const text = String(qty).trim()
  if (!/^\d+(\.\d{1,3})?$/.test(text) || Number(text) <= 0) return 'Enter a quantity above 0.'
  if (WHOLE_UNITS.includes(unit) && !Number.isInteger(Number(text))) return `${unit} must be a whole number.`
  return null
}

export const cartItems = (lines) => lines.filter((line) => !qtyError(line)).map((line) => ({ ...line, qty: Number(line.qty) }))

export const cartTotal = (lines) => billTotal(cartItems(lines))

// Blank means nothing paid.
export function parsePaid(text) {
  const value = String(text).trim()
  if (!value) return 0
  return /^\d+(\.\d{1,2})?$/.test(value) ? toPaise(value) : null
}

export function nextBillNumber({ business, bills }) {
  const highest = bills.reduce((max, bill) => Math.max(max, Number(bill.number.split('-').pop()) || 0), 0)
  return `${business.invoicePrefix}-${String(highest + 1).padStart(4, '0')}`
}

// Saves the bill, its payment and any new customer together, or nothing at all.
export function saveBill(data, { customer, lines, date, paid, method }, today = new Date()) {
  const errors = {}
  const sellable = new Set(sellableProducts(data).map((p) => p.id))

  if (!customer) errors.customer = 'Select or create a customer.'
  if (!lines.length) errors.lines = 'Add at least one product.'
  else if (lines.some((line) => qtyError(line) || !(line.ratePaise > 0))) errors.lines = 'Correct the highlighted quantities.'
  else if (lines.some((line) => !sellable.has(line.productId))) errors.lines = 'Remove products that are no longer active.'
  if (!date || date > toISODate(today)) errors.date = 'Choose today or an earlier date.'

  const total = cartTotal(lines)
  const paidPaise = parsePaid(paid)
  if (paidPaise === null) errors.paid = 'Enter an amount with up to 2 decimals.'
  else if (paidPaise > total) errors.paid = 'Amount paid cannot exceed the total.'
  if (Object.keys(errors).length) return { errors }

  let next = data
  let customerId = customer.id
  if (customer.draft) {
    const saved = saveCustomer(data, customer.draft)
    if (saved.errors) return { errors: { customer: saved.errors.mobile ?? saved.errors.name } }
    next = saved.data
    customerId = saved.id
  } else if (!data.customers.some((c) => c.id === customerId)) {
    return { errors: { customer: 'Select the customer again.' } }
  }

  const number = nextBillNumber(data)
  const bill = { id: `bill-${number}`, number, date, customerId, items: cartItems(lines) }
  const payments = paidPaise > 0
    ? [...next.payments, { id: `pay-${number}`, billId: bill.id, amountPaise: paidPaise, date, method, reference: '' }]
    : next.payments
  return { data: { ...next, bills: [...next.bills, bill], payments }, bill }
}
