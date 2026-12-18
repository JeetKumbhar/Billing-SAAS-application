// Simulated reminders only. Nothing here sends a message.
import { formatINR } from '../../lib/money.js'
import { openBills } from '../payments/payments.js'

export const STATES = { PREVIEWED: 'Demo previewed', QUEUED: 'Demo queued' }

export function reminderText(business, customer, bill) {
  const first = customer.name.split(' ')[0]
  return `Hello ${first}, this is a payment reminder from ${business.name}. Our records show an outstanding balance of ${formatINR(bill.duePaise)} against your bill ${bill.number}. Please contact us if you have already made the payment. Thank you.`
}

export function logReminder(data, { customerId, billId, state }, now = new Date()) {
  const bill = openBills(data, customerId).find((b) => b.id === billId)
  if (!bill || !Object.values(STATES).includes(state)) return { errors: { billId: 'Choose a bill with a balance due.' } }
  const reminder = {
    id: `rem-${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    customerId, billId, amountPaise: bill.duePaise, state, createdAt: now.toISOString(),
  }
  return { data: { ...data, reminders: [...data.reminders, reminder] } }
}
