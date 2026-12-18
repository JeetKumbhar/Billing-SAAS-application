import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import { nextBillNumber } from '../billing/cart.js'
import { saveSettings } from './settings.js'

const data = createSeed(new Date(2026, 11, 17))
const input = { name: ' New  Name ', address: 'A', phone: '1', notes: '', invoicePrefix: 'ab1', logo: null }

describe('settings', () => {
  it('cleans values and applies the new prefix to the next bill only', () => {
    const next = saveSettings(data, input).data
    expect(next.business.name).toBe('New Name')
    expect(nextBillNumber(next)).toBe('AB1-0031')
    expect(selectBills(next).map((b) => b.number)).toEqual(selectBills(data).map((b) => b.number))
  })

  it('validates name and prefix', () => {
    const { errors } = saveSettings(data, { ...input, name: ' ', invoicePrefix: 'x' })
    expect(Object.keys(errors)).toEqual(['name', 'invoicePrefix'])
  })
})
