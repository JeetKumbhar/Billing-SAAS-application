import { errors } from '../../lib/errors.js'
import { truncateIp } from '../../lib/identity.js'
import { DAY_MS } from '../../lib/time.js'
import { accessView, limitReport } from './entitlements.js'

export function planDto(p) {
  return { id: p.id, code: p.code, version: p.version, name: p.name, description: p.description ?? null, status: p.status, priceMinor: p.priceMinor, interval: p.interval, limits: p.limits ?? {}, features: p.features ?? {}, createdAt: p.createdAt ?? null }
}

const snapshotOf = (p) => ({ planId: p.id, code: p.code, version: p.version, name: p.name, priceMinor: p.priceMinor, interval: p.interval, limits: { ...p.limits }, features: { ...p.features } })

export function createSubscriptionService({ plans, subscriptions, businesses, audit, uow, clock, config, usage }) {
  const now = () => clock.now()
  const cfg = config.security.subscription
  const termFor = (expiresAt) => ({ expiresAt, graceUntil: new Date(expiresAt.getTime() + cfg.graceDays * DAY_MS) })
  const view = (sub, tz) => accessView(sub, { now: now(), timeZone: tz, graceDays: cfg.graceDays, expiringSoonDays: cfg.expiringSoonDays })

  const record = (actor, ctx, entry, opts) =>
    audit.record(
      { at: new Date(now()), actorUserId: actor?.id ?? null, actorRole: actor ? 'ADMIN' : 'SYSTEM', outcome: 'SUCCESS', requestId: ctx?.requestId ?? null, ip: truncateIp(ctx?.ip), metadata: {}, ...entry },
      opts,
    )

  async function loadBusiness(id) {
    const b = await businesses.findById(id)
    if (!b) throw errors.notFound('Business not found.')
    return b
  }
  async function loadPlan(id, { mustBeActive = true } = {}) {
    const p = await plans.findById(id)
    if (!p) throw errors.notFound('Plan not found.')
    if (mustBeActive && p.status !== 'ACTIVE') throw errors.conflict('That plan is retired and cannot be assigned.', { planId: 'Retired plan.' })
    return p
  }
  async function loadSub(businessId) {
    const sub = await subscriptions.findByBusiness(businessId)
    if (!sub) throw errors.notFound('This business has no subscription yet. Assign a plan first.')
    return sub
  }
  const futureOrThrow = (date, field = 'expiresAt') => {
    if (!(date.getTime() > now())) throw errors.validation({ [field]: 'Choose a date and time in the future.' })
  }

  // Applies a change with an optimistic version check and an audit row, atomically.
  async function mutate({ actor, ctx, businessId, sub, set = {}, push = {}, event, reason, details, auditAction }) {
    const entry = { event, at: new Date(now()), by: actor?.id ?? null, reason: reason ?? null, details: details ?? {} }
    return uow.run(async (session) => {
      const next = await subscriptions.apply(sub.id, { expectedVersion: sub.version, set, push: { history: entry, ...push } }, { session })
      if (!next) throw errors.conflict('The subscription was changed by someone else. Refresh and try again.')
      await record(actor, ctx, { action: auditAction ?? `subscription.${event}`, targetType: 'Subscription', targetId: sub.id, businessId, reason: reason ?? null, metadata: details ?? {} }, { session })
      return next
    })
  }

  async function detail(business, sub) {
    const used = await usage.forBusiness(business.id)
    const v = view(sub, business.timezone)
    return {
      businessId: business.id,
      businessName: business.name,
      subscription: sub
        ? { status: sub.status, startsAt: sub.startsAt, expiresAt: sub.expiresAt, graceUntil: sub.graceUntil, planSnapshot: sub.planSnapshot, pendingChange: sub.pendingChange ?? null, history: sub.history ?? [], manualPaymentNotes: sub.manualPaymentNotes ?? [] }
        : null,
      access: v,
      usage: limitReport(v.limits, used),
    }
  }

  return {
    // ----- Plans -----
    async createPlan({ actor, input, ctx }) {
      if (await plans.latestByCode(input.code)) throw errors.conflict('A plan with this code already exists. Edit it to create a new version.', { code: 'Already in use.' })
      const created = await uow.run(async (session) => {
        const p = await plans.create({ ...input, version: 1, status: 'ACTIVE', createdBy: actor.id }, { session })
        await record(actor, ctx, { action: 'plan.create', targetType: 'Plan', targetId: p.id, metadata: { code: p.code, version: 1 } }, { session })
        return p
      })
      return planDto(created)
    },

    async listPlans({ status, includeVersions }) {
      const all = await plans.listAll({ status: undefined })
      const latest = new Map()
      for (const p of all) if (!latest.has(p.code) || latest.get(p.code).version < p.version) latest.set(p.code, p)
      let rows = includeVersions ? all : [...latest.values()]
      if (status) rows = rows.filter((p) => p.status === status)
      return rows.map(planDto)
    },

    async getPlan(id) {
      const p = await loadPlan(id, { mustBeActive: false })
      return { ...planDto(p), versions: (await plans.versionsByCode(p.code)).map((v) => ({ id: v.id, version: v.version, priceMinor: v.priceMinor, createdAt: v.createdAt ?? null })) }
    },

    // Editing plan terms never changes an existing subscription: it creates version N+1 for new assignments.
    async updatePlan({ actor, id, patch, ctx }) {
      const current = await loadPlan(id, { mustBeActive: false })
      const latest = await plans.latestByCode(current.code)
      if (latest.id !== current.id) throw errors.conflict('This is an older version. Edit the latest version.')
      if (current.status === 'RETIRED') throw errors.conflict('A retired plan cannot be edited. Reactivate it first.')
      const next = {
        code: current.code, version: current.version + 1, status: 'ACTIVE', createdBy: actor.id,
        name: patch.name ?? current.name, description: patch.description === undefined ? current.description : patch.description,
        priceMinor: patch.priceMinor ?? current.priceMinor, interval: patch.interval ?? current.interval,
        limits: { ...current.limits, ...(patch.limits ?? {}) }, features: { ...current.features, ...(patch.features ?? {}) },
      }
      const created = await uow.run(async (session) => {
        const p = await plans.create(next, { session })
        await record(actor, ctx, { action: 'plan.version', targetType: 'Plan', targetId: p.id, metadata: { code: p.code, version: p.version, changed: Object.keys(patch) } }, { session })
        return p
      })
      return planDto(created)
    },

    async setPlanStatus({ actor, id, status, ctx }) {
      const p = await loadPlan(id, { mustBeActive: false })
      if (p.status === status) throw errors.conflict(`The plan is already ${status.toLowerCase()}.`)
      await uow.run(async (session) => {
        await plans.setStatusForCode(p.code, status, { session })
        await record(actor, ctx, { action: status === 'RETIRED' ? 'plan.retire' : 'plan.reactivate', targetType: 'Plan', targetId: p.id, metadata: { code: p.code } }, { session })
      })
      return planDto({ ...p, status })
    },

    // ----- Subscriptions -----
    async get(businessId) {
      const b = await loadBusiness(businessId)
      return detail(b, await subscriptions.findByBusiness(businessId))
    },

    async assign({ actor, businessId, planId, mode, expiresAt, reason, ctx }) {
      const b = await loadBusiness(businessId)
      if (b.status === 'ARCHIVED') throw errors.conflict('An archived business cannot get a subscription.')
      if (await subscriptions.findByBusiness(businessId)) throw errors.conflict('This business already has a subscription. Use change, activate or extend instead.')
      futureOrThrow(expiresAt)
      const plan = await loadPlan(planId)
      const entry = { event: mode === 'TRIAL' ? 'trial.start' : 'assign', at: new Date(now()), by: actor.id, reason: reason ?? null, details: { plan: `${plan.code}@${plan.version}`, expiresAt } }
      const created = await uow.run(async (session) => {
        const sub = await subscriptions.create({ businessId, status: mode, planSnapshot: snapshotOf(plan), startsAt: new Date(now()), ...termFor(expiresAt), history: [entry], manualPaymentNotes: [], version: 0 }, { session })
        await record(actor, ctx, { action: `subscription.${entry.event}`, targetType: 'Subscription', targetId: sub.id, businessId, reason: reason ?? null, metadata: entry.details }, { session })
        return sub
      }).catch((err) => { if (err?.code === 11000) throw errors.conflict('This business already has a subscription.'); throw err })
      return detail(b, created)
    },

    async change({ actor, businessId, planId, effective, reason, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      const plan = await loadPlan(planId)
      if (sub.planSnapshot.planId === plan.id) throw errors.conflict('The business is already on this plan version.')
      const from = `${sub.planSnapshot.code}@${sub.planSnapshot.version}`
      const to = `${plan.code}@${plan.version}`
      const snap = snapshotOf(plan)
      const next = effective === 'NOW'
        ? await mutate({ actor, ctx, businessId, sub, set: { planSnapshot: snap, pendingChange: null }, event: 'plan.change', reason, details: { from, to, effective } })
        : await mutate({ actor, ctx, businessId, sub, set: { pendingChange: { planSnapshot: snap, requestedAt: new Date(now()), by: actor.id } }, event: 'plan.change.scheduled', reason, details: { from, to, effective } })
      const out = await detail(b, next)
      // Downgrade policy: nothing is deleted. Anything already over the new limit stays, and new additions are blocked.
      out.warnings = effective === 'NOW' ? out.usage.filter((u) => u.exceeded).map((u) => `${u.key}: using ${u.used}, new limit ${u.limit}. Existing data is kept; adding more is blocked until usage is within the limit.`) : []
      return out
    },

    async activate({ actor, businessId, expiresAt, reason, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      futureOrThrow(expiresAt)
      const live = sub.status === 'ACTIVE' && new Date(sub.expiresAt).getTime() >= now()
      if (live) throw errors.conflict('The subscription is already active. Use extend to move the expiry date.')
      const set = { status: 'ACTIVE', ...termFor(expiresAt) }
      const details = { from: sub.status, expiresAt }
      if (sub.pendingChange) { set.planSnapshot = sub.pendingChange.planSnapshot; set.pendingChange = null; details.appliedPendingPlan = `${set.planSnapshot.code}@${set.planSnapshot.version}` }
      return detail(b, await mutate({ actor, ctx, businessId, sub, set, event: 'activate', reason, details }))
    },

    async suspend({ actor, businessId, reason, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      if (sub.status === 'SUSPENDED') throw errors.conflict('The subscription is already suspended.')
      return detail(b, await mutate({ actor, ctx, businessId, sub, set: { status: 'SUSPENDED' }, event: 'suspend', reason, details: { from: sub.status } }))
    },

    async expire({ actor, businessId, reason, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      if (sub.status === 'EXPIRED') throw errors.conflict('The subscription is already expired.')
      const at = new Date(now())
      return detail(b, await mutate({ actor, ctx, businessId, sub, set: { status: 'EXPIRED', expiresAt: at, graceUntil: at }, event: 'expire', reason, details: { from: sub.status, noGrace: true } }))
    },

    async extend({ actor, businessId, expiresAt, days, reason, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      if (!['TRIAL', 'ACTIVE'].includes(sub.status)) throw errors.conflict(`A ${sub.status.toLowerCase()} subscription cannot be extended. Use activate.`)
      const current = new Date(sub.expiresAt)
      const target = expiresAt ?? new Date(Math.max(current.getTime(), now()) + days * DAY_MS)
      futureOrThrow(target)
      if (target.getTime() <= current.getTime()) throw errors.validation({ expiresAt: 'The new expiry must be later than the current one.' })
      const set = { ...termFor(target) }
      const details = { from: current, to: target }
      // A scheduled plan change starts with the next term, i.e. when the previous term had already ended.
      if (sub.pendingChange && current.getTime() < now()) { set.planSnapshot = sub.pendingChange.planSnapshot; set.pendingChange = null; details.appliedPendingPlan = `${set.planSnapshot.code}@${set.planSnapshot.version}` }
      return detail(b, await mutate({ actor, ctx, businessId, sub, set, event: 'extend', reason, details }))
    },

    // Manual/offline payment record. No gateway and no money movement: it is only a note for the Admin.
    async addNote({ actor, businessId, note, amountPaise, reference, ctx }) {
      const b = await loadBusiness(businessId)
      const sub = await loadSub(businessId)
      const entry = { at: new Date(now()), by: actor.id, note, ...(amountPaise !== undefined ? { amountPaise } : {}), ...(reference ? { reference } : {}) }
      return detail(b, await mutate({ actor, ctx, businessId, sub, push: { manualPaymentNotes: entry }, event: 'note', details: { hasAmount: amountPaise !== undefined } }))
    },

    async list({ status, expiringWithinDays, page, pageSize }) {
      const { items, total } = await subscriptions.list({ status, expiringWithinDays, now: now(), page, pageSize })
      const bs = items.length ? await businesses.findManyByIds(items.map((s) => s.businessId)) : []
      const byId = new Map(bs.map((b) => [b.id, b]))
      const data = items.map((s) => {
        const b = byId.get(s.businessId)
        const v = view(s, b?.timezone)
        return { businessId: s.businessId, businessName: b?.name ?? null, businessStatus: b?.status ?? null, plan: v.plan, status: v.status, accessMode: v.accessMode, expiresAt: v.expiresAt, expiresOnLocal: v.expiresOnLocal, remainingDays: v.remainingDays }
      })
      return { data, meta: { page, pageSize, total } }
    },

    // Admin attention list: ending soon, already expired, and active businesses with no subscription at all.
    async alerts() {
      const soon = await this.list({ expiringWithinDays: cfg.expiringSoonDays, page: 1, pageSize: 100 })
      const expired = await this.list({ status: 'EXPIRED', page: 1, pageSize: 100 })
      const active = await businesses.list({ status: 'ACTIVE', sort: 'createdAt', order: 'desc', page: 1, pageSize: 100 })
      const subs = active.items.length ? await subscriptions.findByBusinessIds(active.items.map((b) => b.id)) : []
      const have = new Set(subs.map((s) => s.businessId))
      return {
        expiringSoon: soon.data,
        expired: expired.data,
        withoutSubscription: active.items.filter((b) => !have.has(b.id)).map((b) => ({ businessId: b.id, businessName: b.name })),
      }
    },

    // Marks lapsed TRIAL/ACTIVE subscriptions EXPIRED. Safe to run repeatedly and from several processes.
    async sweepExpired() {
      const due = await subscriptions.findDueForExpiry(now())
      let expired = 0
      for (const sub of due) {
        try {
          await mutate({ actor: null, ctx: null, businessId: sub.businessId, sub, set: { status: 'EXPIRED' }, event: 'auto_expire', details: { from: sub.status, expiresAt: sub.expiresAt }, auditAction: 'subscription.auto_expire' })
          expired += 1
        } catch (err) {
          if (err?.code !== 'CONFLICT') throw err
        }
      }
      return { expired }
    },

    // Safe summary for the business workspace: no prices, no admin notes, no history.
    async entitlements(ctx) {
      const sub = await subscriptions.findByBusiness(ctx.businessId)
      const v = view(sub, ctx.business.timezone)
      const used = await usage.forBusiness(ctx.businessId)
      return { ...v, usage: limitReport(v.limits, used) }
    },

    view,
  }
}
