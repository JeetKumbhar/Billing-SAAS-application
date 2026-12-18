import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { selectDashboard } from '../dashboard/summary.js'
import { selectReport } from './reports.js'

const TODAY = new Date(2026, 11, 17)
const data = createSeed(TODAY)
const sum = (rows, key = 'paise') => rows.reduce((s, r) => s + r[key], 0)

describe('reports', () => {
  const all = selectReport(data, {})

  it('breakdowns add up to the headline figures', () => {
    expect(sum(all.byCategory)).toBe(all.salesPaise)
    expect(sum(all.byMethod)).toBe(all.receivedPaise)
    expect(sum(all.customers, 'billedPaise')).toBe(all.salesPaise)
    expect(sum(all.customers, 'duePaise')).toBe(all.outstandingPaise)
  })

  it('matches the dashboard and the bills', () => {
    expect(all.salesPaise).toBe(sum(selectBills(data), 'totalPaise'))
    const dash = selectDashboard(data, 'all', TODAY)
    expect([all.salesPaise, all.receivedPaise, all.outstandingPaise]).toEqual([dash.salesPaise, dash.receivedPaise, dash.outstandingPaise])
  })

  it('limits sales and payments to the date range', () => {
    const one = selectReport(data, { from: '2026-12-17', to: '2026-12-17' })
    expect(one.billCount).toBe(1)
    expect(one.outstandingPaise).toBe(all.outstandingPaise)
    expect(selectReport(data, { from: '2030-01-01' }).salesPaise).toBe(0)
  })
})
