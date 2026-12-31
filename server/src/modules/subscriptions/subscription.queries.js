// "Effective" status = what the business actually experiences right now. A stored TRIAL/ACTIVE record whose
// expiry has passed is EXPIRED even before the background sweep has updated it.
export function effectiveStatusFilter(status, now) {
  const at = new Date(now)
  switch (status) {
    case 'TRIAL':
    case 'ACTIVE':
      return { status, expiresAt: { $gte: at } }
    case 'SUSPENDED':
      return { status: 'SUSPENDED' }
    case 'EXPIRED':
      return { $or: [{ status: 'EXPIRED' }, { status: { $in: ['TRIAL', 'ACTIVE'] }, expiresAt: { $lt: at } }] }
    default:
      return {}
  }
}

export function subscriptionFilter({ status, expiringWithinDays, businessIds, now }) {
  const parts = []
  if (status) parts.push(effectiveStatusFilter(status, now))
  if (expiringWithinDays != null) {
    parts.push({ status: { $in: ['TRIAL', 'ACTIVE'] }, expiresAt: { $gte: new Date(now), $lte: new Date(now + expiringWithinDays * 86_400_000) } })
  }
  if (businessIds) parts.push({ businessId: { $in: businessIds } })
  return parts.length === 0 ? {} : parts.length === 1 ? parts[0] : { $and: parts }
}
