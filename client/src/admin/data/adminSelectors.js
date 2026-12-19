import { daysBefore, toISODate } from '../../lib/dates.js'

export const EXPIRY_WARNING_DAYS = 14
export const SUB_STATUSES = ['Active', 'Trial', 'Expired', 'Suspended']

const MS_PER_DAY = 86400000
const dayNumber = (iso) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY)
}
export const daysUntil = (iso, today = new Date()) => dayNumber(iso) - dayNumber(toISODate(today))

export function timeAgo(iso, now = new Date()) {
  const minutes = Math.max(0, Math.round((now - new Date(iso)) / 60000))
  const unit = (value, name) => `${value} ${name}${value === 1 ? '' : 's'} ago`
  if (minutes < 60) return minutes < 1 ? 'Just now' : unit(minutes, 'minute')
  if (minutes < 1440) return unit(Math.floor(minutes / 60), 'hour')
  return unit(Math.floor(minutes / 1440), 'day')
}

// Alerts: expiring within 14 days (active or trial), expired, and pending activation.
export function selectNotifications(data, today = new Date()) {
  const subOf = (businessId) => data.subscriptions.find((s) => s.businessId === businessId)
  const alerts = []
  data.businesses.forEach((business) => {
    const sub = subOf(business.id)
    const link = `/admin/businesses/${business.id}`
    if (sub?.status === 'Expired') {
      alerts.push({ id: `exp-${business.id}`, kind: 'expired', title: 'Subscription expired', text: `${business.name} expired on ${sub.expiryDate}.`, to: link })
    } else if (sub && ['Active', 'Trial'].includes(sub.status)) {
      const left = daysUntil(sub.expiryDate, today)
      if (left >= 0 && left <= EXPIRY_WARNING_DAYS) {
        alerts.push({ id: `soon-${business.id}`, kind: 'expiring', title: 'Subscription expiring soon', text: `${business.name}: ${left} ${left === 1 ? 'day' : 'days'} left.`, to: link })
      }
    }
    if (business.status === 'Pending Activation') {
      alerts.push({ id: `pend-${business.id}`, kind: 'pending', title: 'Pending activation', text: `${business.name} is waiting to be activated.`, to: link })
    }
  })
  return alerts
}

export function selectAdminDashboard(data, today = new Date()) {
  const countBy = (rows, key, value) => rows.filter((row) => row[key] === value).length
  const subs = data.subscriptions
  const planName = (businessId) => data.plans.find((p) => p.id === subs.find((s) => s.businessId === businessId)?.planId)?.name ?? '-'
  const ownerName = (id) => data.owners.find((o) => o.id === id)?.name ?? '-'

  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (5 - i), 1)
    return { key: toISODate(date).slice(0, 7), label: date.toLocaleDateString('en-IN', { month: 'short' }) }
  })

  return {
    totalBusinesses: data.businesses.length,
    activeBusinesses: countBy(data.businesses, 'status', 'Active'),
    suspendedBusinesses: countBy(data.businesses, 'status', 'Suspended'),
    pendingBusinesses: countBy(data.businesses, 'status', 'Pending Activation'),
    totalOwners: data.owners.length,
    activeSubscriptions: countBy(subs, 'status', 'Active'),
    trialSubscriptions: countBy(subs, 'status', 'Trial'),
    expiredSubscriptions: countBy(subs, 'status', 'Expired'),
    growth: months.map((m) => ({ ...m, count: data.businesses.filter((b) => b.registeredOn.startsWith(m.key)).length })),
    distribution: SUB_STATUSES.map((status) => ({ status, count: countBy(subs, 'status', status) })),
    recentBusinesses: [...data.businesses]
      .sort((a, b) => b.registeredOn.localeCompare(a.registeredOn) || b.id.localeCompare(a.id))
      .slice(0, 5)
      .map((b) => ({ ...b, ownerName: ownerName(b.ownerId), planName: planName(b.id) })),
    recentActivity: [...data.activity].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5),
    notifications: selectNotifications(data, today),
  }
}

export { daysBefore }
