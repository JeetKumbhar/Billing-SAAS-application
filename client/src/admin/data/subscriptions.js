// Subscription rules for the Admin demo. Each change returns { data } or { errors } and never mutates input.
// Subscription status is independent of business status: changing one never changes the other.
import { toISODate } from '../../lib/dates.js'
import { daysUntil } from './adminSelectors.js'
import { addMonths, withActivity } from './businesses.js'

export const EXTENSIONS = [1, 3, 6, 12]
export const SUB_ACTIONS = {
  activate: { label: 'Activate', from: ['Trial', 'Expired', 'Suspended'], to: 'Active', action: 'Subscription activated', verb: 'Activated' },
  suspend: { label: 'Suspend', from: ['Active', 'Trial'], to: 'Suspended', action: 'Subscription suspended', verb: 'Suspended' },
  expire: { label: 'Mark Expired', from: ['Active', 'Trial', 'Suspended'], to: 'Expired', action: 'Subscription marked expired', verb: 'Marked expired' },
}
export const availableActions = (status) => Object.keys(SUB_ACTIONS).filter((key) => SUB_ACTIONS[key].from.includes(status))
const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

export function selectSubscriptionRows(data, today = new Date()) {
  return data.subscriptions.map((sub) => {
    const business = data.businesses.find((b) => b.id === sub.businessId)
    const plan = data.plans.find((p) => p.id === sub.planId)
    const owner = data.owners.find((o) => o.id === business?.ownerId)
    return { ...sub, ownerName: owner?.name ?? '-', businessName: business?.name ?? '-', businessStatus: business?.status ?? '', planName: plan?.name ?? '-', daysLeft: daysUntil(sub.expiryDate, today) }
  })
}

export function filterSubscriptions(rows, { search = '', status = '', planId = '' }) {
  const term = clean(search).toLowerCase()
  return rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !planId || r.planId === planId)
    .filter((r) => !term || r.businessName.toLowerCase().includes(term) || r.id.toLowerCase().includes(term))
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
}

export function planCards(data) {
  return data.plans.map((plan) => ({ ...plan, businessCount: data.subscriptions.filter((s) => s.planId === plan.id).length }))
}

// Which limits of the new plan the business already exceeds (shown as a warning, not a block).
export function limitWarnings(data, businessId, planId) {
  const plan = data.plans.find((p) => p.id === planId)
  const use = data.usage.find((u) => u.businessId === businessId)
  if (!plan || !use) return []
  return [['products', 'Products', plan.productLimit], ['staff', 'Staff accounts', plan.staffLimit], ['storageMb', 'Storage (MB)', plan.storageMb]]
    .filter(([key, , limit]) => use[key] > limit)
    .map(([key, label, limit]) => `${label}: using ${use[key]}, ${plan.name} allows ${limit}`)
}

const find = (data, id) => data.subscriptions.find((s) => s.id === id)
const update = (data, id, change) => ({ ...data, subscriptions: data.subscriptions.map((s) => (s.id === id ? { ...s, ...change } : s)) })
const names = (data, sub) => data.businesses.find((b) => b.id === sub.businessId) ?? { name: '-', ownerId: null }

export function changePlan(data, id, planId, now = new Date()) {
  const sub = find(data, id)
  const plan = data.plans.find((p) => p.id === planId && p.active)
  if (!sub) return { errors: { planId: 'Subscription not found.' } }
  if (!plan) return { errors: { planId: 'Choose a plan.' } }
  if (plan.id === sub.planId) return { errors: { planId: 'The business is already on this plan.' } }
  const old = data.plans.find((p) => p.id === sub.planId)
  const business = names(data, sub)
  const next = update(data, id, { planId })
  return { data: withActivity(next, now, [{ action: 'Plan changed', businessId: sub.businessId, ownerId: business.ownerId, description: `Changed plan for ${business.name}: ${old?.name ?? '-'} to ${plan.name}` }]) }
}

// Extends from the current expiry, or from today when the subscription has already lapsed. Status is left alone.
export function extendExpiry(data, id, months, now = new Date()) {
  const sub = find(data, id)
  if (!sub) return { errors: { months: 'Subscription not found.' } }
  if (!EXTENSIONS.includes(Number(months))) return { errors: { months: 'Choose how long to extend.' } }
  const today = toISODate(now)
  const base = sub.expiryDate > today ? sub.expiryDate : today
  const business = names(data, sub)
  const next = update(data, id, { expiryDate: addMonths(base, Number(months)) })
  return { data: withActivity(next, now, [{ action: 'Expiry extended', businessId: sub.businessId, ownerId: business.ownerId, description: `Extended subscription expiry for ${business.name} by ${months} ${Number(months) === 1 ? 'month' : 'months'}` }]) }
}

export function changeSubscriptionStatus(data, id, key, reason = '', now = new Date()) {
  const rule = SUB_ACTIONS[key]
  const sub = find(data, id)
  if (!rule || !sub || !rule.from.includes(sub.status)) return { errors: { status: `Cannot ${rule?.label.toLowerCase() ?? 'change'} a subscription that is ${sub?.status ?? 'missing'}.` } }
  const why = clean(reason)
  if (key === 'suspend' && !why) return { errors: { reason: 'Enter a reason for the suspension.' } }
  const business = names(data, sub)
  const next = update(data, id, { status: rule.to })
  return { data: withActivity(next, now, [{ action: rule.action, businessId: sub.businessId, ownerId: business.ownerId, description: `${rule.verb} subscription for ${business.name}${why ? `. Reason: ${why}` : ''}` }]) }
}
