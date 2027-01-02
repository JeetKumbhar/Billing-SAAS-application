import { errors } from '../../lib/errors.js'
import { stateName } from '../../lib/gst.js'
import { truncateIp } from '../../lib/identity.js'
import { formatMobile } from '../../lib/phone.js'
import { hasPermission } from '../../lib/permissions.js'
import { nameKey } from '../catalogue/catalogue.queries.js'
import { parseLookup } from './customer.queries.js'
import { customerDraft } from './customer.schemas.js'

const isDup = (err) => err?.code === 11000
const EMPTY_SUMMARY = { billCount: 0, totalBilledPaise: 0, paidPaise: 0, outstandingPaise: 0, source: 'NO_BILL_HISTORY' }

export function createCustomerService(deps) {
  const { customers, audit, uow, clock } = deps
  const now = () => clock.now()
  const record = (actor, entry, opts) =>
    audit.record({ at: new Date(now()), actorUserId: actor.userId, actorRole: actor.role, businessId: actor.businessId, outcome: 'SUCCESS', requestId: actor.requestId ?? null, ip: truncateIp(actor.ip), metadata: {}, ...entry }, opts)

  const view = (c) => ({
    id: c.id, name: c.name, mobile: c.mobile, mobileDisplay: formatMobile(c.mobile), address: c.address, billingAddress: c.billingAddress,
    gstin: c.gstin, stateCode: c.stateCode, stateName: c.stateCode ? stateName(c.stateCode) : null, notes: c.notes, active: c.active,
    version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt,
  })
  // The copy a bill keeps, so old invoices never change when the customer record is edited later.
  const snapshot = (c) => ({ name: c.name, mobile: c.mobile, address: c.address, billingAddress: c.billingAddress, gstin: c.gstin, stateCode: c.stateCode })

  // Duplicate policy: the same mobile number (normalized to 10 digits) cannot be used twice in one business. The same name with a
  // different number is allowed. The error carries the existing customer so the screen can offer "use this customer".
  const duplicate = (existing) =>
    errors.duplicateCustomer(
      existing.active ? `${existing.name} already uses this mobile number.` : `${existing.name} (inactive) already uses this mobile number. Reactivate that customer instead.`,
      { mobile: 'This mobile number is already used by another customer.', existingCustomerId: existing.id, existingCustomerName: existing.name, existingCustomerActive: existing.active },
    )

  // GSTIN and state must agree. A GSTIN sets the state when none is given. The state on its own is fine.
  function resolveTax(current, body) {
    const gstin = 'gstin' in body ? body.gstin : current.gstin
    let stateCode = 'stateCode' in body ? body.stateCode : current.stateCode
    if (gstin && !('stateCode' in body) && ('gstin' in body || !stateCode)) stateCode = gstin.slice(0, 2)
    if (gstin && stateCode && gstin.slice(0, 2) !== stateCode) throw errors.validation({ stateCode: 'The state must match the first two digits of the GSTIN.' })
    return { gstin: gstin ?? null, stateCode: stateCode ?? null }
  }

  async function insert(actor, body, opts) {
    const taxed = resolveTax({ gstin: null, stateCode: null }, body)
    const existing = await customers.findByMobile(actor.businessId, body.mobile, opts)
    if (existing) throw duplicate(existing)
    try {
      const c = await customers.create(
        actor.businessId,
        { name: body.name, nameKey: nameKey(body.name), mobile: body.mobile, address: body.address ?? null, billingAddress: body.billingAddress ?? null, ...taxed, notes: body.notes ?? null, active: true, createdBy: actor.userId, updatedBy: actor.userId },
        opts,
      )
      await record(actor, { action: 'customer.create', targetType: 'Customer', targetId: c.id, metadata: { fields: Object.keys(body) } }, opts)
      return c
    } catch (err) {
      if (isDup(err)) {
        const winner = await customers.findByMobile(actor.businessId, body.mobile) // two requests raced; the unique index chose one
        if (winner) throw duplicate(winner)
      }
      throw err
    }
  }

  const lookupResult = (match, extra = {}) => ({ match, customer: null, candidates: [], ...extra })

  return {
    view,
    snapshot,

    async list(actor, query) {
      const { items, total } = await customers.list(actor.businessId, query)
      return { data: items.map(view), meta: { page: query.page, pageSize: query.pageSize, total } }
    },

    async get(actor, id) {
      const c = await customers.findById(actor.businessId, id)
      if (!c) throw errors.notFound('Customer not found.')
      const summary = deps.customerHistory ? await deps.customerHistory.summary(actor.businessId, c.id) : EMPTY_SUMMARY
      return { ...view(c), summary }
    },

    async create(actor, body) {
      return view(await insert(actor, body))
    },

    async update(actor, id, body) {
      const { version, ...changes } = body
      const current = await customers.findById(actor.businessId, id)
      if (!current) throw errors.notFound('Customer not found.')
      const patch = { ...changes, updatedBy: actor.userId }
      if ('gstin' in changes || 'stateCode' in changes) Object.assign(patch, resolveTax(current, changes))
      if (changes.name !== undefined) patch.nameKey = nameKey(changes.name)
      if (changes.mobile && changes.mobile !== current.mobile) {
        const other = await customers.findByMobile(actor.businessId, changes.mobile)
        if (other && other.id !== current.id) throw duplicate(other)
      }
      try {
        const c = await customers.updateVersioned(actor.businessId, id, version, patch)
        if (!c) throw errors.staleVersion()
        await record(actor, { action: 'customer.update', targetType: 'Customer', targetId: c.id, metadata: { fields: Object.keys(changes) } })
        return view(c)
      } catch (err) {
        if (isDup(err)) {
          const winner = await customers.findByMobile(actor.businessId, changes.mobile)
          if (winner) throw duplicate(winner)
        }
        throw err
      }
    },

    // Customers are never deleted (bills refer to them). Inactive customers stay in history but cannot be chosen for new bills.
    async setActive(actor, id, active, { version } = {}) {
      const current = await customers.findById(actor.businessId, id)
      if (!current) throw errors.notFound('Customer not found.')
      if (version !== undefined && version !== current.version) throw errors.staleVersion()
      const c = current.active === active ? current : await customers.setStatus(actor.businessId, id, active)
      if (current.active !== active) await record(actor, { action: active ? 'customer.reactivate' : 'customer.deactivate', targetType: 'Customer', targetId: id })
      return view(c)
    },

    // Explicit ambiguity handling. The server never silently picks one of several people.
    //   EXACT        one full mobile number or one full name matched
    //   AMBIGUOUS    several customers share that exact name: the screen must ask which one
    //   SUGGESTIONS  nothing matched exactly; partial matches are offered, none is chosen for you
    //   INACTIVE     the mobile belongs to a deactivated customer
    //   NONE         nothing found
    async lookup(actor, q) {
      const p = parseLookup(q)
      if (p.kind === 'empty' || p.kind === 'tooShort') throw errors.validation({ q: 'Type at least 2 letters of a name or 3 digits of a mobile number.' })
      const b = actor.businessId
      if (p.kind === 'mobile') {
        const c = await customers.findByMobile(b, p.mobile)
        if (!c) return lookupResult('NONE')
        return c.active ? lookupResult('EXACT', { customer: view(c) }) : lookupResult('INACTIVE', { customer: view(c) })
      }
      if (p.kind === 'partialMobile') {
        const found = await customers.suggest(b, { search: p.digits })
        return found.length ? lookupResult('SUGGESTIONS', { candidates: found.map(view) }) : lookupResult('NONE')
      }
      const exact = await customers.findByNameKey(b, p.key)
      if (exact.length === 1) return lookupResult('EXACT', { customer: view(exact[0]) })
      if (exact.length > 1) return lookupResult('AMBIGUOUS', { candidates: exact.slice(0, 10).map(view) })
      const found = await customers.suggest(b, { search: p.key })
      return found.length ? lookupResult('SUGGESTIONS', { candidates: found.map(view) }) : lookupResult('NONE')
    },

    // Only this business's own bills and payments, and only for a customer that belongs to this business.
    async statement(actor, id, query) {
      const c = await customers.findById(actor.businessId, id)
      if (!c) throw errors.notFound('Customer not found.')
      if (typeof deps.customerHistory?.statement !== 'function') return { data: [], meta: { page: query.page, pageSize: query.pageSize, total: 0, source: 'NO_BILL_HISTORY', customer: { id: c.id, name: c.name } } }
      const { items, total, totals } = await deps.customerHistory.statement(actor.businessId, c.id, query)
      return { data: items, meta: { page: query.page, pageSize: query.pageSize, total, totals: totals ?? null, source: 'BILLS', customer: { id: c.id, name: c.name } } }
    },

    // ---- for the bill flow (Phase 25) ----
    // Exactly one of customerId / draft. A draft is created INSIDE the caller's transaction (pass { session }), so if the bill
    // fails, the new customer is rolled back with it and nothing is left behind.
    async resolveForBill(actor, { customerId, draft } = {}, opts) {
      if (Boolean(customerId) === Boolean(draft)) throw errors.validation({ customerId: 'Choose an existing customer or enter a new one.' })
      if (customerId) {
        const c = await customers.findById(actor.businessId, customerId, opts)
        if (!c) throw errors.validation({ customerId: 'This customer was not found in your business.' })
        if (!c.active) throw errors.validation({ customerId: 'This customer is inactive. Reactivate them or choose another.' })
        return { customer: c, created: false, snapshot: snapshot(c) }
      }
      if (!hasPermission(actor, 'customers.manage')) throw errors.forbidden('You need the customers permission to add a new customer.')
      const c = await insert(actor, customerDraft.parse(draft), opts) // same rules and normalization as POST /customers
      return { customer: c, created: true, snapshot: snapshot(c) }
    },
    async withDraftTransaction(actor, input, work) {
      return uow.run(async (session) => {
        const resolved = await this.resolveForBill(actor, input, { session })
        return work(resolved, { session })
      })
    },
  }
}
