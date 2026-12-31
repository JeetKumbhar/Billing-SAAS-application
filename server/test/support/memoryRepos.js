// In-memory implementations of the repository interfaces, used by the HTTP tests.
// They apply the SAME query builders as the MongoDB repositories (through mingo) and imitate unique indexes,
// conditional updates and transactions. test/repositories.contract.test.js runs the real MongoDB repositories.
import { Query } from 'mingo'
import { businessFilter, userFilter } from '../../src/modules/businesses/business.queries.js'
import { subscriptionFilter } from '../../src/modules/subscriptions/subscription.queries.js'
import { assertBusinessId } from '../../src/lib/tenant.js'
import { auditFilter } from '../../src/modules/audit/audit.queries.js'

let counter = 0
export const newId = () => (++counter).toString(16).padStart(24, '0')
const clone = (o) => (o ? structuredClone(o) : null)
const dup = (field) => Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyPattern: { [field]: 1 } })
const sortBy = (items, sort, order) => {
  const dir = order === 'asc' ? 1 : -1
  const key = sort ?? 'createdAt'
  return [...items].sort((a, b) => (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : a.id > b.id ? dir : -dir))
}
const page = (items, p, size) => items.slice((p - 1) * size, p * size)
const matches = (filter, docs) => docs.filter((d) => new Query(filter).test({ ...d, _id: d.id }))

export function createMemoryRepos({ now = () => Date.now() } = {}) {
  const state = { users: [], memberships: [], businesses: [], audit: [], plans: [], subscriptions: [], counters: [] }
  let seq = 0
  const stamp = () => new Date(now() + ++seq)

  const users = {
    async findById(id) { return clone(state.users.find((u) => u.id === String(id))) },
    async findManyByIds(ids) { return clone(state.users.filter((u) => ids.includes(u.id))) },
    async findByIdentifier({ type, value }) { return clone(state.users.find((u) => u[type] === value)) },
    async create(data) {
      if (!data.email && !data.mobile) throw Object.assign(new Error('identifier required'), { name: 'ValidationError' })
      if (data.email && state.users.some((u) => u.email === data.email)) throw dup('email')
      if (data.mobile && state.users.some((u) => u.mobile === data.mobile)) throw dup('mobile')
      const user = { platformRole: 'NONE', status: 'ACTIVE', sessionVersion: 0, failedLogins: 0, lockedUntil: null, lastLoginAt: null, mustChangePassword: false, disabledAt: null, disabledReason: null, createdAt: stamp(), ...data, id: newId() }
      state.users.push(user)
      return clone(user)
    },
    async update(id, patch) {
      const u = state.users.find((x) => x.id === id)
      for (const f of ['email', 'mobile']) if (patch[f] && state.users.some((o) => o.id !== id && o[f] === patch[f])) throw dup(f)
      Object.assign(u, patch)
      return clone(u)
    },
    async list({ ids, search, status, sort, order, page: p, pageSize }) {
      const all = sortBy(matches(userFilter({ ids, search, status }), state.users), sort, order)
      return { items: clone(page(all, p, pageSize)), total: all.length }
    },
    async registerFailedLogin(id, { now: t, max, lockMs }) {
      const u = state.users.find((x) => x.id === id)
      u.failedLogins += 1
      if (u.failedLogins >= max) { u.failedLogins = 0; u.lockedUntil = new Date(t + lockMs) }
      return clone(u)
    },
    async markLoginSuccess(id, t) {
      const u = state.users.find((x) => x.id === id)
      Object.assign(u, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(t) })
      return clone(u)
    },
    async setPassword(id, passwordHash, { mustChange = false } = {}) {
      const u = state.users.find((x) => x.id === id)
      Object.assign(u, { passwordHash, mustChangePassword: mustChange, failedLogins: 0, lockedUntil: null, sessionVersion: u.sessionVersion + 1 })
      return clone(u)
    },
    async setStatus(id, { status, reason, now: t }) {
      const u = state.users.find((x) => x.id === id)
      Object.assign(u, status === 'DISABLED' ? { status, disabledAt: new Date(t), disabledReason: reason ?? null } : { status, disabledAt: null, disabledReason: null })
      u.sessionVersion += 1
      return clone(u)
    },
    async bumpSessionVersion(id) {
      const u = state.users.find((x) => x.id === id)
      u.sessionVersion += 1
      return clone(u)
    },
  }

  const memberships = {
    async findActiveByUser(userId) { return clone(state.memberships.filter((m) => m.userId === userId && m.status === 'ACTIVE')) },
    async findById(id) { return clone(state.memberships.find((m) => m.id === String(id))) },
    async findByUserAndBusiness(userId, businessId) { return clone(state.memberships.find((m) => m.userId === userId && m.businessId === businessId)) },
    async findPrimaryOwner(businessId) { return clone(state.memberships.find((m) => m.businessId === businessId && m.isPrimaryOwner && m.status === 'ACTIVE')) },
    async findManyByIds(ids) { return clone(state.memberships.filter((m) => ids.includes(m.id))) },
    async findOwnerMembershipsByUsers(userIds) { return clone(state.memberships.filter((m) => userIds.includes(m.userId) && m.role === 'OWNER' && m.status !== 'REMOVED')) },
    async ownerUserIds() { return [...new Set(state.memberships.filter((m) => m.role === 'OWNER' && m.status !== 'REMOVED').map((m) => m.userId))] },
    async countActiveStaff(businessId) { return state.memberships.filter((m) => m.businessId === businessId && m.role === 'STAFF' && m.status === 'ACTIVE').length },
    async create(data) {
      if (state.memberships.some((m) => m.userId === data.userId && m.businessId === data.businessId)) throw dup('userId')
      const m = { status: 'ACTIVE', isPrimaryOwner: false, permissions: {}, history: [], ...data, id: newId() }
      if (m.isPrimaryOwner && m.status === 'ACTIVE' && state.memberships.some((x) => x.businessId === m.businessId && x.isPrimaryOwner && x.status === 'ACTIVE')) throw dup('businessId')
      state.memberships.push(m)
      return clone(m)
    },
    async demotePrimaryOwner(id, { to, by, reason, now: t }) {
      const m = state.memberships.find((x) => x.id === id && x.isPrimaryOwner && x.status === 'ACTIVE')
      if (!m) return null
      Object.assign(m, { isPrimaryOwner: false, role: 'STAFF', ...(to === 'REMOVED' ? { status: 'REMOVED', removedAt: new Date(t) } : {}) })
      m.history.push({ action: `ownership.ended:${to}`, at: new Date(t), by, reason })
      return clone(m)
    },
    async promoteToPrimaryOwner(id, { by, reason, now: t }) {
      const m = state.memberships.find((x) => x.id === id)
      if (state.memberships.some((x) => x.id !== id && x.businessId === m.businessId && x.isPrimaryOwner && x.status === 'ACTIVE')) throw dup('businessId')
      Object.assign(m, { role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', removedAt: null })
      m.history.push({ action: 'ownership.granted', at: new Date(t), by, reason })
      return clone(m)
    },
  }

  const businesses = {
    async findById(id) { return clone(state.businesses.find((b) => b.id === String(id))) },
    async findManyByIds(ids) { return clone(state.businesses.filter((b) => ids.includes(b.id))) },
    async create(data) {
      if (state.businesses.some((b) => b.slug === data.slug)) throw dup('slug')
      const b = { status: 'PENDING', statusReason: null, statusHistory: [], primaryOwnerMembershipId: null, timezone: 'Asia/Kolkata', currency: 'INR', createdAt: stamp(), ...data, id: newId() }
      state.businesses.push(b)
      return clone(b)
    },
    async update(id, patch) { return clone(Object.assign(state.businesses.find((b) => b.id === id), patch)) },
    async list({ search, status, sort, order, page: p, pageSize }) {
      const all = sortBy(matches(businessFilter({ search, status }), state.businesses), sort, order)
      return { items: clone(page(all, p, pageSize)), total: all.length }
    },
    async countByStatus() {
      const out = {}
      for (const b of state.businesses) out[b.status] = (out[b.status] ?? 0) + 1
      return out
    },
    async transitionStatus(id, { from, to, reason, by, now: t }) {
      const b = state.businesses.find((x) => x.id === id && x.status === from)
      if (!b) return null
      Object.assign(b, { status: to, statusReason: reason ?? null })
      b.statusHistory.push({ from, to, at: new Date(t), by, reason: reason ?? null })
      return clone(b)
    },
    async setPrimaryOwner(id, { expected, membershipId }) {
      const b = state.businesses.find((x) => x.id === id && (x.primaryOwnerMembershipId ?? null) === (expected ?? null))
      if (!b) return null
      b.primaryOwnerMembershipId = membershipId
      return clone(b)
    },
  }

  const audit = {
    async record(entry) { state.audit.push({ id: newId(), ...clone(entry) }) },
    async list({ page: p, pageSize, ...criteria }) {
      const all = matches(auditFilter(criteria), state.audit).sort((a, b) => new Date(b.at) - new Date(a.at) || (a.id < b.id ? 1 : -1))
      return { items: clone(page(all, p, pageSize)), total: all.length }
    },
  }

  const plans = {
    async findById(id) { return clone(state.plans.find((p) => p.id === String(id))) },
    async findManyByIds(ids) { return clone(state.plans.filter((p) => ids.includes(p.id))) },
    async latestByCode(code) { return clone([...state.plans].filter((p) => p.code === code).sort((a, b) => b.version - a.version)[0]) },
    async versionsByCode(code) { return clone(state.plans.filter((p) => p.code === code).sort((a, b) => b.version - a.version)) },
    async create(data) {
      if (state.plans.some((p) => p.code === data.code && p.version === data.version)) throw dup('code')
      const p = { ...data, id: newId(), createdAt: stamp() }
      state.plans.push(p)
      return clone(p)
    },
    async listAll({ status } = {}) { return clone(state.plans.filter((p) => !status || p.status === status).sort((a, b) => (a.code === b.code ? b.version - a.version : a.code < b.code ? -1 : 1))) },
    async setStatusForCode(code, status) { state.plans.filter((p) => p.code === code).forEach((p) => { p.status = status }) },
  }

  const subscriptions = {
    async findByBusiness(businessId) { return clone(state.subscriptions.find((s) => s.businessId === businessId)) },
    async findByBusinessIds(ids) { return clone(state.subscriptions.filter((s) => ids.includes(s.businessId))) },
    async create(data) {
      if (state.subscriptions.some((s) => s.businessId === data.businessId)) throw dup('businessId')
      const s = { ...data, id: newId(), version: 0 }
      state.subscriptions.push(s)
      return clone(s)
    },
    async apply(id, { expectedVersion, set = {}, push = {} }) {
      const s = state.subscriptions.find((x) => x.id === id && x.version === expectedVersion)
      if (!s) return null
      Object.assign(s, set)
      for (const [k, v] of Object.entries(push)) (s[k] ??= []).push(clone(v))
      s.version += 1
      return clone(s)
    },
    async list({ status, expiringWithinDays, now: t, page: p, pageSize }) {
      const all = matches(subscriptionFilter({ status, expiringWithinDays, now: t }), state.subscriptions).sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt))
      return { items: clone(page(all, p, pageSize)), total: all.length }
    },
    async count({ status, expiringWithinDays, now: t } = {}) { return matches(subscriptionFilter({ status, expiringWithinDays, now: t }), state.subscriptions).length },
    async findDueForExpiry(t) { return clone(state.subscriptions.filter((s) => ['TRIAL', 'ACTIVE'].includes(s.status) && new Date(s.expiresAt).getTime() < t)) },
  }

  // Per-business atomic counters (the real one is an upsert + $inc).
  const counters = {
    async next(businessId, key) {
      assertBusinessId(businessId)
      const c = state.counters.find((x) => x.businessId === businessId && x.key === key) ?? (state.counters.push({ businessId, key, seq: 0 }), state.counters.at(-1))
      c.seq += 1
      return c.seq
    },
  }

  // Transactions are serialized and rolled back on error, like a MongoDB transaction that aborts.
  let tail = Promise.resolve()
  const uow = {
    run(fn) {
      const run = tail.then(async () => {
        const snapshot = structuredClone(state)
        try {
          return await fn({ memory: true })
        } catch (err) {
          for (const key of Object.keys(snapshot)) state[key] = snapshot[key]
          throw err
        }
      })
      tail = run.catch(() => {})
      return run
    },
  }

  return { state, users, memberships, businesses, audit, plans, subscriptions, counters, uow }
}
