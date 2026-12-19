// Business rules for the Admin demo. Each change returns { data } or { errors } and never mutates input.
import { normalizeMobile } from '../../features/customers/customers.js'
import { toISODate } from '../../lib/dates.js'

export const BUSINESS_STATUSES = ['Active', 'Suspended', 'Pending Activation']
export const DURATIONS = [1, 3, 6, 12]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const first = new Date(y, m - 1 + months, 1)
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return toISODate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, lastDay)))
}

const nextNumber = (rows, prefix) =>
  rows.reduce((max, row) => Math.max(max, Number(row.id.replace(`${prefix}-`, '')) || 0), 0) + 1
export const makeId = (rows, prefix, base = 1000) => `${prefix}-${String(Math.max(nextNumber(rows, prefix), base + 1)).padStart(4, '0')}`

export function withActivity(data, now, entries) {
  let n = nextNumber(data.activity, 'ACT')
  const added = entries.map((entry) => ({ id: `ACT-${String(n++).padStart(4, '0')}`, at: now.toISOString(), actor: 'SaaS Admin', ...entry }))
  return { ...data, activity: [...data.activity, ...added] }
}

export function selectBusinessRows(data) {
  return data.businesses.map((business) => {
    const owner = data.owners.find((o) => o.id === business.ownerId)
    const sub = data.subscriptions.find((s) => s.businessId === business.id)
    const plan = data.plans.find((p) => p.id === sub?.planId)
    return {
      ...business,
      ownerName: owner?.name ?? '-', ownerEmail: owner?.email ?? '', ownerMobile: owner?.mobile ?? '',
      planId: plan?.id ?? '', planName: plan?.name ?? '-', expiryDate: sub?.expiryDate ?? '', subscriptionStatus: sub?.status ?? '',
    }
  })
}

export const SORTS = {
  newest: ['Newest first', (a, b) => b.registeredOn.localeCompare(a.registeredOn) || b.id.localeCompare(a.id)],
  oldest: ['Oldest first', (a, b) => a.registeredOn.localeCompare(b.registeredOn) || a.id.localeCompare(b.id)],
  nameAsc: ['Name A to Z', (a, b) => a.name.localeCompare(b.name)],
  nameDesc: ['Name Z to A', (a, b) => b.name.localeCompare(a.name)],
  expirySoon: ['Expiry soonest', (a, b) => a.expiryDate.localeCompare(b.expiryDate)],
  expiryLate: ['Expiry latest', (a, b) => b.expiryDate.localeCompare(a.expiryDate)],
}

export function filterBusinesses(rows, { search = '', status = '', planId = '', sort = 'newest' }) {
  const term = clean(search).toLowerCase()
  const digits = /^\+?[\d\s-]+$/.test(term) ? term.replace(/\D/g, '') : ''
  const phoneMatch = (value) => digits.length >= 3 && value.replace(/\D/g, '').includes(digits)
  return rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !planId || r.planId === planId)
    .filter((r) => !term || [r.name, r.ownerName, r.email, r.ownerEmail].some((v) => v.toLowerCase().includes(term)) || phoneMatch(r.phone) || phoneMatch(r.ownerMobile))
    .sort(SORTS[sort][1])
}

function validateBusinessFields(input) {
  const errors = {}
  const phone = normalizeMobile(input.phone)
  const email = clean(input.email)
  if (!clean(input.name)) errors.name = 'Enter the business name.'
  if (!clean(input.type)) errors.type = 'Enter the business type.'
  if (!phone) errors.phone = 'Enter a 10-digit phone number.'
  if (email && !EMAIL.test(email)) errors.email = 'Enter a valid email address.'
  return { errors, fields: { name: clean(input.name), type: clean(input.type), phone, email, address: clean(input.address) } }
}

export function createBusiness(data, input, now = new Date()) {
  const { errors, fields } = validateBusinessFields(input)
  const ownerEmail = clean(input.ownerEmail).toLowerCase()
  const ownerMobile = normalizeMobile(input.ownerMobile)
  if (!clean(input.ownerName)) errors.ownerName = 'Enter the owner name.'
  if (!EMAIL.test(ownerEmail)) errors.ownerEmail = 'Enter a valid owner email.'
  else if (data.owners.some((o) => o.email.toLowerCase() === ownerEmail)) errors.ownerEmail = 'This email already belongs to another owner.'
  if (!ownerMobile) errors.ownerMobile = 'Enter a 10-digit owner mobile number.'
  if (!data.plans.some((p) => p.id === input.planId && p.active)) errors.planId = 'Choose a plan.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate ?? '')) errors.startDate = 'Choose a start date.'
  if (!DURATIONS.includes(Number(input.duration))) errors.duration = 'Choose a duration.'
  if (!BUSINESS_STATUSES.includes(input.status)) errors.status = 'Choose a status.'
  if (!['Trial', 'Active'].includes(input.subscriptionStatus)) errors.subscriptionStatus = 'Choose the subscription type.'
  if (Object.keys(errors).length) return { errors }

  const id = makeId(data.businesses, 'BIZ')
  const ownerId = makeId(data.owners, 'OWN')
  const today = toISODate(now)
  const business = { id, ...fields, ownerId, registeredOn: today, status: input.status }
  const owner = { id: ownerId, name: clean(input.ownerName), email: ownerEmail, mobile: ownerMobile, businessId: id, createdOn: today, status: 'Active' }
  const subscription = {
    id: makeId(data.subscriptions, 'SUB', 0), businessId: id, planId: input.planId, startDate: input.startDate,
    expiryDate: addMonths(input.startDate, Number(input.duration)), status: input.subscriptionStatus,
  }
  const usage = { businessId: id, products: 0, customers: 0, bills: 0, payments: 0, staff: 0, storageMb: 0 }
  const next = {
    ...data,
    businesses: [...data.businesses, business], owners: [...data.owners, owner],
    subscriptions: [...data.subscriptions, subscription], usage: [...data.usage, usage],
  }
  return {
    business,
    data: withActivity(next, now, [
      { action: 'Business created', businessId: id, ownerId, description: `Created new business: ${business.name}` },
      { action: 'Owner created', businessId: id, ownerId, description: `Created owner account: ${owner.name} for ${business.name}` },
    ]),
  }
}

export function editBusiness(data, id, input, now = new Date()) {
  const existing = data.businesses.find((b) => b.id === id)
  if (!existing) return { errors: { name: 'Business not found.' } }
  const { errors, fields } = validateBusinessFields(input)
  if (Object.keys(errors).length) return { errors }
  const next = { ...data, businesses: data.businesses.map((b) => (b.id === id ? { ...b, ...fields } : b)) }
  return { data: withActivity(next, now, [{ action: 'Business edited', businessId: id, ownerId: existing.ownerId, description: `Updated business details: ${fields.name}` }]) }
}

const TRANSITIONS = {
  activate: { from: 'Pending Activation', to: 'Active', action: 'Business activated', verb: 'Activated' },
  suspend: { from: 'Active', to: 'Suspended', action: 'Business suspended', verb: 'Suspended' },
  reactivate: { from: 'Suspended', to: 'Active', action: 'Business reactivated', verb: 'Reactivated' },
}
export const statusAction = (status) => ({ 'Pending Activation': 'activate', Active: 'suspend', Suspended: 'reactivate' })[status]
export const ACTION_LABELS = { activate: 'Activate', suspend: 'Suspend', reactivate: 'Reactivate' }

// Only the status changes. Products, customers, bills, owners and subscriptions are left as they are.
export function changeBusinessStatus(data, id, action, reason = '', now = new Date()) {
  const rule = TRANSITIONS[action]
  const business = data.businesses.find((b) => b.id === id)
  if (!rule || !business || business.status !== rule.from) return { errors: { status: `Cannot ${action} a business that is ${business?.status ?? 'missing'}.` } }
  const why = clean(reason)
  if (action === 'suspend' && !why) return { errors: { reason: 'Enter a reason for the suspension.' } }
  const next = { ...data, businesses: data.businesses.map((b) => (b.id === id ? { ...b, status: rule.to } : b)) }
  const description = `${rule.verb} ${business.name}${why ? `. Reason: ${why}` : ''}`
  return { data: withActivity(next, now, [{ action: rule.action, businessId: id, ownerId: business.ownerId, description }]) }
}
