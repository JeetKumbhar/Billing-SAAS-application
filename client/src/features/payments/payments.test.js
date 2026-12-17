import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills, selectCustomerSummaries } from '../../data/selectors.js'
import { openBills, paymentSummary, recordPayment } from './payments.js'

const TODAY = new Date(2026, 11, 17)
const data = createSeed(TODAY)
const pay = (source, amount, extra) => recordPayment(source, { billId: 'bill-18', amount, date: '2026-12-17', ...extra }, TODAY)
const st18 = (source) => selectBills(source).find((b) => b.id === 'bill-18')

describe('recording payments', () => {
  it('reduces the due and keeps earlier payments', () => {
    const next = pay(data, '2500').data
    expect(st18(next).duePaise).toBe(1000000)
    expect(next.payments.length).toBe(data.payments.length + 1)
  })

  it('marks a bill paid and then refuses more', () => {
    const next = pay(data, '12500').data
    expect(st18(next).status).toBe('Paid')
    expect(Boolean(pay(next, '1').errors)).toBe(true)
  })

  it('rejects bad amounts and dates', () => {
    expect(Boolean(pay(data, '12500.01').errors.amount)).toBe(true)
    expect(Boolean(pay(data, '0').errors.amount)).toBe(true)
    expect(Boolean(pay(data, '1', { date: '2026-12-18' }).errors.date)).toBe(true)
    expect(Boolean(pay(data, '1', { date: '2020-01-01' }).errors.date)).toBe(true)
  })
})

describe('payment figures', () => {
  it('reconciles cards with the customer table', () => {
    const next = pay(data, '2500').data
    const rows = selectCustomerSummaries(next)
    const summary = paymentSummary(next, TODAY)
    expect(rows.reduce((s, r) => s + r.paidPaise, 0)).toBe(summary.collectedPaise)
    expect(rows.reduce((s, r) => s + r.duePaise, 0)).toBe(summary.outstandingPaise)
    expect(rows.filter((r) => r.duePaise > 0).length).toBe(summary.customersWithDue)
    expect(summary.monthPaise - paymentSummary(data, TODAY).monthPaise).toBe(250000)
  })

  it('lists open bills oldest first', () => {
    const dates = openBills(data, 'cus-1').map((b) => b.date)
    expect(dates).toEqual([...dates].sort())
  })
})
