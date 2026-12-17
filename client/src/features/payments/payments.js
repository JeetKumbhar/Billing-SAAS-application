// Payment rules. Earlier payments are never edited; each one is a new record.
import { sumAmounts } from '../../lib/billing.js'
import { toISODate } from '../../lib/dates.js'
import { toPaise } from '../../lib/money.js'
import { selectBills } from '../../data/selectors.js'

export const METHODS = ['Cash', 'UPI', 'Bank transfer']

// Unpaid bills of one customer, oldest first.
export const openBills = (data, customerId) =>
  selectBills(data)
    .filter((b) => b.customerId === customerId && b.duePaise > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))

export function paymentSummary(data, today = new Date()) {
  const month = toISODate(today).slice(0, 7)
  const owing = selectBills(data).filter((b) => b.duePaise > 0)
  return {
    collectedPaise: sumAmounts(data.payments),
    monthPaise: sumAmounts(data.payments.filter((p) => p.date.startsWith(month))),
    outstandingPaise: owing.reduce((sum, b) => sum + b.duePaise, 0),
    customersWithDue: new Set(owing.map((b) => b.customerId)).size,
  }
}

export function recordPayment(data, { billId, amount, date, method = '', reference = '' }, today = new Date()) {
  const bill = selectBills(data).find((b) => b.id === billId)
  const text = String(amount).trim()
  const errors = {}

  if (!bill || bill.duePaise <= 0) errors.billId = 'Choose a bill with a balance due.'
  const amountPaise = /^\d+(\.\d{1,2})?$/.test(text) ? toPaise(text) : 0
  if (amountPaise <= 0) errors.amount = 'Enter an amount above 0, with up to 2 decimals.'
  else if (bill && amountPaise > bill.duePaise) errors.amount = 'Amount cannot exceed the balance due.'
  if (!date || date > toISODate(today)) errors.date = 'Choose today or an earlier date.'
  else if (bill && date < bill.date) errors.date = 'Date cannot be before the bill date.'
  if (Object.keys(errors).length) return { errors }

  const payment = {
    id: `pay-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    billId, amountPaise, date, method, reference: reference.trim(),
  }
  return { data: { ...data, payments: [...data.payments, payment] }, payment }
}
