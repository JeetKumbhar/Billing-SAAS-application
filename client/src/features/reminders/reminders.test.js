import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { logReminder, reminderText } from './reminders.js'

const data = createSeed(new Date(2026, 11, 17))
const bill = { number: 'ST-0018', duePaise: 1250000 }

describe('reminders', () => {
  it('writes the demo message with the correct due', () => {
    const text = reminderText(data.business, data.customers[0], bill)
    expect(text).toContain('Hello Rahul, this is a payment reminder from Sarthak Traders.')
    expect(text).toContain('₹12,500')
  })

  it('logs only demo states and never delivery states', () => {
    const next = logReminder(data, { customerId: 'cus-1', billId: 'bill-18', state: 'Demo queued' }).data
    expect(next.reminders[0].state).toBe('Demo queued')
    expect(next.reminders[0].amountPaise).toBe(1250000)
    expect(Boolean(logReminder(data, { customerId: 'cus-1', billId: 'bill-18', state: 'Sent' }).errors)).toBe(true)
  })

  it('refuses a bill with nothing due', () => {
    expect(Boolean(logReminder(data, { customerId: 'cus-1', billId: 'bill-1', state: 'Demo queued' }).errors)).toBe(true)
  })
})
