import { errors } from '../../lib/errors.js'
import { redactMetadata } from '../audit/audit.queries.js'
import { accessView, limitReport } from '../subscriptions/entitlements.js'
import { createSubscriptionService } from '../subscriptions/subscription.service.js'

// Platform-level insight for the SaaS Admin: counts, plan usage and the audit trail.
// Deliberately has no access to customers, bills, payments, stock or invoices; only counters and business-level facts.
export function createInsightsService(deps) {
  const { businesses, subscriptions, audit, usage, config, clock } = deps
  const now = () => clock.now()
  const cfg = config.security.subscription
  const subSvc = createSubscriptionService(deps)

  const auditView = (e) => ({
    id: e.id, at: e.at, actorUserId: e.actorUserId, actorRole: e.actorRole, action: e.action, targetType: e.targetType, targetId: e.targetId,
    businessId: e.businessId, outcome: e.outcome, reason: e.reason, metadata: redactMetadata(e.metadata), requestId: e.requestId, ip: e.ip,
  })

  async function usageFor(b) {
    const sub = await subscriptions.findByBusiness(b.id)
    const v = accessView(sub, { now: now(), timeZone: b.timezone, graceDays: cfg.graceDays, expiringSoonDays: cfg.expiringSoonDays })
    const counters = await usage.forBusiness(b.id)
    const limits = limitReport(v.limits, counters)
    return {
      businessId: b.id, businessName: b.name, businessStatus: b.status,
      plan: v.plan, subscriptionStatus: v.status, accessMode: v.accessMode, expiresOnLocal: v.expiresOnLocal,
      counters, limits, overLimit: limits.filter((l) => l.exceeded).map((l) => l.key),
    }
  }

  return {
    async dashboard() {
      const t = now()
      const [byStatus, trial, active, expired, suspended, expiringSoon, alerts, recent] = await Promise.all([
        businesses.countByStatus(),
        subscriptions.count({ status: 'TRIAL', now: t }),
        subscriptions.count({ status: 'ACTIVE', now: t }),
        subscriptions.count({ status: 'EXPIRED', now: t }),
        subscriptions.count({ status: 'SUSPENDED', now: t }),
        subscriptions.count({ expiringWithinDays: cfg.expiringSoonDays, now: t }),
        subSvc.alerts(),
        audit.list({ page: 1, pageSize: 10 }),
      ])
      const statuses = { PENDING: 0, ACTIVE: 0, SUSPENDED: 0, ARCHIVED: 0, ...byStatus }
      return {
        generatedAt: new Date(t).toISOString(),
        businesses: { total: Object.values(statuses).reduce((a, b) => a + b, 0), ...statuses },
        subscriptions: { trial, active, expired, suspended, expiringSoon },
        attention: { withoutSubscription: alerts.withoutSubscription.length, expired: alerts.expired.length, expiringSoon: alerts.expiringSoon.length, listsCappedAt: 100 },
        recentActivity: recent.items.map(auditView),
      }
    },

    async listAudit(query) {
      const { page, pageSize, ...criteria } = query
      const { items, total } = await audit.list({ page, pageSize, ...criteria })
      return { data: items.map(auditView), meta: { page, pageSize, total } }
    },

    async businessAudit(businessId, query) {
      if (!(await businesses.findById(businessId))) throw errors.notFound('Business not found.')
      return this.listAudit({ ...query, businessId })
    },

    async businessUsage(businessId) {
      const b = await businesses.findById(businessId)
      if (!b) throw errors.notFound('Business not found.')
      return usageFor(b)
    },

    async usageList({ page, pageSize, status, search }) {
      const { items, total } = await businesses.list({ search, status, sort: 'name', order: 'asc', page, pageSize })
      return { data: await Promise.all(items.map(usageFor)), meta: { page, pageSize, total } }
    },
  }
}
