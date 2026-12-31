import { errors } from '../../lib/errors.js'
import { DAY_MS, calendarDaysLeft, localDate } from '../../lib/time.js'

/**
 * What a business may do right now, derived from its subscription record. Nothing here reads the business or
 * user status: those are separate (a suspended business is blocked in tenantContext, an expired subscription only limits writes).
 *   FULL      - trial/active term running
 *   GRACE     - term ended but inside the grace period: still full access, with a warning
 *   READ_ONLY - grace over, suspended, or no subscription: can view data, cannot add or change anything
 */
export function accessView(sub, { now, timeZone = 'Asia/Kolkata', graceDays = 7, expiringSoonDays = 7 }) {
  if (!sub) {
    return { hasSubscription: false, status: 'NONE', accessMode: 'READ_ONLY', limits: {}, features: {}, plan: null, expiresAt: null, graceUntil: null, remainingDays: 0, expiresOnLocal: null, warnings: ['No subscription is set up for this business yet.'] }
  }
  const expiresAt = new Date(sub.expiresAt)
  const graceUntil = new Date(sub.graceUntil ?? expiresAt.getTime() + graceDays * DAY_MS)
  const lapsed = now > expiresAt.getTime()
  let status = sub.status
  let accessMode = 'FULL'
  const warnings = []
  if (sub.status === 'SUSPENDED') {
    accessMode = 'READ_ONLY'
    warnings.push('The subscription is suspended. You can view your data but cannot make changes.')
  } else if (lapsed || sub.status === 'EXPIRED') {
    status = 'EXPIRED'
    if (now < graceUntil.getTime()) {
      accessMode = 'GRACE'
      warnings.push(`The subscription has ended. Full access continues until ${localDate(graceUntil, timeZone)}; renew before then.`)
    } else {
      accessMode = 'READ_ONLY'
      warnings.push('The subscription has ended. You can view your data but cannot make changes until it is renewed.')
    }
  } else if (expiresAt.getTime() - now <= expiringSoonDays * DAY_MS) {
    warnings.push(`The subscription ends on ${localDate(expiresAt, timeZone)}.`)
  }
  const p = sub.planSnapshot
  return {
    hasSubscription: true,
    status,
    storedStatus: sub.status,
    accessMode,
    plan: { code: p.code, name: p.name, version: p.version, interval: p.interval },
    limits: p.limits ?? {},
    features: p.features ?? {},
    expiresAt: expiresAt.toISOString(),
    graceUntil: graceUntil.toISOString(),
    remainingDays: calendarDaysLeft(expiresAt, now, timeZone),
    expiresOnLocal: localDate(expiresAt, timeZone),
    pendingPlan: sub.pendingChange ? { name: sub.pendingChange.planSnapshot.name, version: sub.pendingChange.planSnapshot.version } : null,
    warnings,
  }
}

// Which limits are already exceeded (for example after a downgrade). Existing data is never deleted;
// the policy is that NEW additions are blocked until usage is back within the limit.
export function limitReport(limits, usage) {
  return Object.entries(limits ?? {})
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, limit]) => ({ key, limit, used: usage[key] ?? 0, exceeded: (usage[key] ?? 0) > limit, atLimit: (usage[key] ?? 0) >= limit }))
}

// Call from any route that ADDS something counted by a plan limit, passing the current usage.
export function assertWithinLimit(subscription, key, used, adding = 1) {
  const limit = subscription?.limits?.[key]
  if (limit === null || limit === undefined) return
  if (used + adding > limit) {
    throw errors.planLimit(`Your plan allows up to ${limit} (${key}). Remove some or upgrade your plan to add more.`, { [key]: `Limit ${limit} reached.` })
  }
}

export const requireFeature = (feature) => (req, _res, next) => {
  const ok = req.ctx?.subscription?.features?.[feature] === true
  return ok ? next() : next(errors.featureLocked(feature))
}

// Blocks every state-changing tenant request while the subscription is read-only. Reads always work.
export function requireWriteAccess(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.ctx?.subscription?.accessMode === 'READ_ONLY') return next(errors.readOnly())
  next()
}
