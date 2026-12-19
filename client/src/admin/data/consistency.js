// Checks that the Admin data agrees with itself across every screen. Read-only.
const dupes = (rows) => rows.length - new Set(rows.map((r) => r.id)).size

export function checkConsistency(data) {
  const { plans, businesses, owners, subscriptions, usage, activity } = data
  const bizIds = new Set(businesses.map((b) => b.id))
  const planIds = new Set(plans.map((p) => p.id))
  const ownerById = new Map(owners.map((o) => [o.id, o]))
  const emails = owners.map((o) => o.email.toLowerCase())
  const count = (rows, key, id) => rows.filter((r) => r[key] === id).length
  const checks = [
    ['IDs are unique in every list', [plans, businesses, owners, subscriptions, activity].every((rows) => dupes(rows) === 0)],
    ['Every business has exactly one primary owner of its own', businesses.every((b) => ownerById.get(b.ownerId)?.businessId === b.id)],
    ['Every owner belongs to an existing business', owners.every((o) => bizIds.has(o.businessId))],
    ['Owner emails are unique', new Set(emails).size === emails.length],
    ['Every business has exactly one subscription', businesses.every((b) => count(subscriptions, 'businessId', b.id) === 1) && subscriptions.every((s) => bizIds.has(s.businessId))],
    ['Every subscription uses an existing plan', subscriptions.every((s) => planIds.has(s.planId))],
    ['Every business has exactly one usage record', businesses.every((b) => count(usage, 'businessId', b.id) === 1) && usage.every((u) => bizIds.has(u.businessId))],
    ['Activity refers only to existing businesses and owners', activity.every((a) => bizIds.has(a.businessId) && ownerById.has(a.ownerId))],
    ['Subscription dates are in order', subscriptions.every((s) => s.expiryDate >= s.startDate)],
  ]
  return checks.map(([label, ok]) => ({ label, ok }))
}
