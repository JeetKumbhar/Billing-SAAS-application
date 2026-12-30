import { Query } from 'mingo'
import { describe, expect, it } from 'vitest'
import { businessFilter, escapeRegex, sortSpec, userFilter } from '../src/modules/businesses/business.queries.js'

const docs = [
  { _id: 1, name: 'Alpha Traders', slug: 'alpha', legalName: null, status: 'ACTIVE', contact: { mobile: '9811111111', email: 'a@x.test' } },
  { _id: 2, name: 'Alpha.Steel', slug: 'alpha-steel', legalName: 'AS Ltd', status: 'PENDING', contact: { mobile: null, email: null } },
  { _id: 3, name: 'Beta', slug: 'beta', legalName: null, status: 'ACTIVE', contact: { mobile: '9822222222', email: 'b@x.test' } },
]
const run = (filter) => docs.filter((d) => new Query(filter).test(d)).map((d) => d._id)

describe('query builders (evaluated with a MongoDB query engine)', () => {
  it('filters by status and searches several fields case-insensitively', () => {
    expect(run(businessFilter({ status: 'ACTIVE' }))).toEqual([1, 3])
    expect(run(businessFilter({ search: 'ALPHA' }))).toEqual([1, 2])
    expect(run(businessFilter({ search: '9822' }))).toEqual([3])
    expect(run(businessFilter({ search: 'b@x' }))).toEqual([3])
    expect(run(businessFilter({ search: 'as ltd' }))).toEqual([2])
    expect(run(businessFilter({ search: '  ' }))).toEqual([1, 2, 3])
  })
  it('treats search text literally, not as a pattern', () => {
    expect(run(businessFilter({ search: 'alpha.steel' }))).toEqual([2])
    expect(run(businessFilter({ search: 'a.pha' }))).toEqual([])
    expect(run(businessFilter({ search: '.*' }))).toEqual([])
    expect(escapeRegex('a+b(c)')).toBe('a\\+b\\(c\\)')
  })
  it('builds user filters with an id list', () => {
    const users = [{ _id: 1, name: 'Asha', email: 'a@x', mobile: '9811111111', status: 'ACTIVE' }, { _id: 2, name: 'Bharat', email: 'b@x', mobile: null, status: 'DISABLED' }]
    const f = (x) => users.filter((u) => new Query(userFilter(x)).test(u)).map((u) => u._id)
    expect(f({ ids: [2] })).toEqual([2])
    expect(f({ ids: [1, 2], status: 'DISABLED' })).toEqual([2])
    expect(f({ search: '9811' })).toEqual([1])
  })
  it('limits sort fields to a safe list', () => {
    expect(sortSpec('name', 'asc')).toEqual({ name: 1, _id: 1 })
    expect(sortSpec('passwordHash', 'desc')).toEqual({ createdAt: -1, _id: -1 })
  })
})
