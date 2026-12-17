import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { selectDashboard } from './summary.js'

const TODAY = new Date(2026, 11, 17)
const data = createSeed(TODAY)

describe('dashboard summary', () => {
  it('reconciles all-time sales, received and outstanding', () => {
    const summary = selectDashboard(data, 'all', TODAY)
    expect(summary.billCount).toBe(selectBills(data).length)
    expect(summary.salesPaise - summary.receivedPaise).toBe(summary.outstandingPaise)
  })

  it('limits sales to the period but keeps current outstanding', () => {
    const all = selectDashboard(data, 'all', TODAY)
    const today = selectDashboard(data, 'today', TODAY)
    expect(today.billCount).toBe(1)
    expect(today.recentBills[0].number).toBe('ST-0030')
    expect(today.outstandingPaise).toBe(all.outstandingPaise)
  })

  it('handles an empty business', () => {
    const empty = { ...data, bills: [], payments: [], customers: [] }
    const summary = selectDashboard(empty, '30d', TODAY)
    expect(summary.salesPaise).toBe(0)
    expect(summary.recentBills).toEqual([])
  })
})
