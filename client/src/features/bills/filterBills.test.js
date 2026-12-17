import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { filterBills } from './filterBills.js'

const TODAY = new Date(2026, 11, 17)
const bills = selectBills(createSeed(TODAY))
const run = (filters) => filterBills(bills, filters, TODAY)

describe('bill filters', () => {
  it('lists newest first', () => {
    expect(run({})[0].number).toBe('ST-0030')
  })

  it('searches by number, name and mobile', () => {
    expect(run({ search: 'st-0018' }).length).toBe(1)
    expect(run({ search: 'rahul' }).every((b) => b.customerId === 'cus-1')).toBe(true)
    expect(run({ search: '000002' }).every((b) => b.customerId === 'cus-2')).toBe(true)
  })

  it('combines status, customer and period', () => {
    const rows = run({ status: 'Partially Paid', customerId: 'cus-1', period: 'all' })
    expect(rows.map((b) => b.number)).toEqual(['ST-0018'])
    expect(run({ period: 'today' }).length).toBe(1)
  })
})
