import { tenantFilter } from '../../lib/tenant.js'
import { Counter } from './counter.model.js'

// Returns the next number (1, 2, 3...) for this business and key. Atomic: concurrent callers never get the same number.
// Pass the transaction session so a bill that fails to save does not burn a number.
export const counterRepository = {
  async next(businessId, key, opts) {
    const options = { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, ...(opts?.session ? { session: opts.session } : {}) }
    for (let attempt = 0; ; attempt += 1) {
      try {
        const doc = await Counter.findOneAndUpdate(tenantFilter(businessId, { key }), { $inc: { seq: 1 } }, options)
        return doc.seq
      } catch (err) {
        // Two first-ever callers can race on the upsert; the loser retries and simply increments.
        if (err?.code === 11000 && attempt < 3) continue
        throw err
      }
    }
  },
}
