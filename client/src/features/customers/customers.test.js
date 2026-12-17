import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { normalizeMobile, saveCustomer, searchCustomers, validateCustomer } from './customers.js'

const data = createSeed(new Date(2026, 11, 17))

describe('customers', () => {
  it('normalizes mobile numbers and rejects bad ones', () => {
    expect(normalizeMobile('9999912345')).toBe('+91 99999 12345')
    expect(normalizeMobile('+91-99999 12345')).toBe('+91 99999 12345')
    expect(normalizeMobile('12345')).toBe(null)
    expect(normalizeMobile('abc9999912345')).toBe(null)
  })

  it('blocks a duplicate mobile but allows editing its owner', () => {
    const { mobile } = data.customers[0]
    expect(Boolean(saveCustomer(data, { name: 'Other', mobile }).errors)).toBe(true)
    expect(Boolean(saveCustomer(data, { ...data.customers[0], name: 'Rahul P' }).data)).toBe(true)
  })

  it('validating a draft does not add a customer', () => {
    const before = data.customers.length
    expect(validateCustomer(data.customers, { name: 'New', mobile: '9999912345' }).customer.name).toBe('New')
    expect(data.customers.length).toBe(before)
  })

  it('searches by name or mobile and returns every match', () => {
    expect(searchCustomers(data.customers, 'sh').length).toBe(3)
    expect(searchCustomers(data.customers, '000002')[0].name).toBe('Priya Sharma')
    expect(searchCustomers(data.customers, 'nobody')).toEqual([])
  })
})
