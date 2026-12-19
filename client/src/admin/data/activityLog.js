// Read-only view of the append-only admin activity log. Nothing here changes an entry.
import { toISODate } from '../../lib/dates.js'

export function selectActivityRows(data) {
  return [...data.activity]
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .map((entry) => ({
      ...entry,
      day: toISODate(new Date(entry.at)),
      businessName: data.businesses.find((b) => b.id === entry.businessId)?.name ?? '-',
      ownerName: data.owners.find((o) => o.id === entry.ownerId)?.name ?? '-',
    }))
}

export const activityActions = (data) => [...new Set(data.activity.map((a) => a.action))].sort()

// from and to are inclusive YYYY-MM-DD dates in local time.
export function filterActivity(rows, { search = '', action = '', businessId = '', ownerId = '', from = '', to = '' }) {
  const term = search.trim().toLowerCase()
  return rows
    .filter((r) => !action || r.action === action)
    .filter((r) => !businessId || r.businessId === businessId)
    .filter((r) => !ownerId || r.ownerId === ownerId)
    .filter((r) => !from || r.day >= from)
    .filter((r) => !to || r.day <= to)
    .filter((r) => !term || [r.description, r.action, r.businessName, r.ownerName].some((v) => v.toLowerCase().includes(term)))
}
