import mongoose from 'mongoose'
import { beforeAll, describe, expect, it } from 'vitest'
import { trustFilter } from '../src/lib/trust.js'
import { auditFilter } from '../src/modules/audit/audit.queries.js'
import { AuditLog } from '../src/modules/audit/audit.model.js'
import { businessFilter, userFilter } from '../src/modules/businesses/business.queries.js'
import { Business } from '../src/modules/businesses/business.model.js'
import { Subscription } from '../src/modules/subscriptions/subscription.model.js'
import { subscriptionFilter } from '../src/modules/subscriptions/subscription.queries.js'
import { User } from '../src/modules/users/user.model.js'

// Reproduces what the real database layer does with our filters, without a database: Mongoose casts the filter
// (with sanitizeFilter on, exactly as connection.js sets it) and throws CastError if an operator was neutralised.
const castOk = (Model, filter) => {
  const q = Model.find(filter)
  q._castConditions()
  if (q.error()) throw q.error()
  return q.getFilter()
}
const id = 'a'.repeat(24)
const now = Date.now()

beforeAll(() => { mongoose.set('sanitizeFilter', true); mongoose.set('strictQuery', true) })

describe('sanitizeFilter and our query builders', () => {
  it('rejects untrusted operator filters (proves the guard is on)', () => {
    expect(() => castOk(Subscription, subscriptionFilter({ status: 'TRIAL', now }))).toThrow(/Cast to date failed/)
  })
  it('accepts every subscription filter once trusted', () => {
    for (const f of [{ status: 'TRIAL' }, { status: 'ACTIVE' }, { status: 'EXPIRED' }, { status: 'SUSPENDED' }, { expiringWithinDays: 7 }, { status: 'ACTIVE', expiringWithinDays: 7 }, { businessIds: [id] }, {}]) {
      expect(() => castOk(Subscription, trustFilter(subscriptionFilter({ ...f, now })))).not.toThrow()
    }
    expect(() => castOk(Subscription, trustFilter({ status: { $in: ['TRIAL', 'ACTIVE'] }, expiresAt: { $lt: new Date(now) } }))).not.toThrow()
  })
  it('accepts business, user, audit and id-list filters once trusted', () => {
    expect(() => castOk(Business, trustFilter(businessFilter({ search: 'sar.*(', status: 'ACTIVE' })))).not.toThrow()
    expect(() => castOk(User, trustFilter(userFilter({ ids: [id], search: 'jeet', status: 'ACTIVE' })))).not.toThrow()
    expect(() => castOk(AuditLog, trustFilter(auditFilter({ businessId: id, action: 'business.', from: new Date(now), to: new Date(now + 1) })))).not.toThrow()
    expect(() => castOk(Business, trustFilter({ _id: { $in: [id] } }))).not.toThrow()
  })
  it('still neutralises operators that arrive as user input', () => {
    // A raw request value such as {"$ne": null} is NOT trusted: it is wrapped in $eq and fails to cast, so it can never match every record.
    expect(() => castOk(User, { email: { $ne: null } })).toThrow(/Cast to string failed/)
  })
  it('trustFilter leaves the filter shape and Dates unchanged', () => {
    const d = new Date(now)
    const f = trustFilter({ $or: [{ a: 1 }, { b: { $gte: d } }], c: d, e: 'x' })
    expect(f.c).toBe(d)
    expect(f.$or[1].b.$gte).toBe(d)
  })
})
