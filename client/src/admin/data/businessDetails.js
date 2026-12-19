// Read-only view of one business for the Admin console: profile, subscription and high-level usage only.
// Tenant records (customer names, invoices, payments) are never included.
import { daysUntil } from './adminSelectors.js'

// Limits exist only for products, staff and storage on a plan. Counts without a limit are shown as plain numbers.
const LIMITED = [
  ['products', 'Products', 'productLimit', ''],
  ['staff', 'Staff accounts', 'staffLimit', ''],
  ['storageMb', 'Storage', 'storageMb', ' MB'],
]
const COUNTS = [['customers', 'Customers'], ['bills', 'Bills'], ['payments', 'Payments']]

export function usageMeter(used, limit) {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
  const state = used > limit ? 'over' : percent >= 80 ? 'near' : 'ok'
  return { used, limit, percent, state }
}

export function remainingDays(subscription, today = new Date()) {
  if (!subscription) return null
  const days = daysUntil(subscription.expiryDate, today)
  return { days, label: days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} remaining` : days === 0 ? 'Expires today' : `Expired ${-days} ${days === -1 ? 'day' : 'days'} ago` }
}

export function selectBusinessDetails(data, id, today = new Date()) {
  const business = data.businesses.find((b) => b.id === id)
  if (!business) return null
  const owner = data.owners.find((o) => o.id === business.ownerId)
  const subscription = data.subscriptions.find((s) => s.businessId === id)
  const plan = data.plans.find((p) => p.id === subscription?.planId)
  const use = data.usage.find((u) => u.businessId === id)
  const meters = plan && use ? LIMITED.map(([key, label, limitKey, unit]) => ({ key, label, unit, ...usageMeter(use[key], plan[limitKey]) })) : []
  const counts = use ? COUNTS.map(([key, label]) => ({ key, label, value: use[key] })) : []
  const activity = data.activity.filter((a) => a.businessId === id).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
  return { business, owner, subscription, plan, meters, counts, remaining: remainingDays(subscription, today), activity }
}
