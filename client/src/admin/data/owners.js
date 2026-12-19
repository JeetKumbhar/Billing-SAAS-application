// Owner rules for the Admin demo. Each change returns { data } or { errors } and never mutates input.
// The primary owner is whoever business.ownerId points to, so a business can never have two or none.
import { normalizeMobile } from '../../features/customers/customers.js'
import { toISODate } from '../../lib/dates.js'
import { makeId, withActivity } from './businesses.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

export const OWNER_STATUSES = ['Active', 'Disabled']
export const OWNER_ROLES = ['Primary', 'Secondary']

export function selectOwnerRows(data) {
  return data.owners.map((owner) => {
    const business = data.businesses.find((b) => b.id === owner.businessId)
    return { ...owner, businessName: business?.name ?? '-', role: business?.ownerId === owner.id ? 'Primary' : 'Secondary' }
  })
}

export function filterOwners(rows, { search = '', status = '', role = '' }) {
  const term = clean(search).toLowerCase()
  const digits = /^\+?[\d\s-]+$/.test(term) ? term.replace(/\D/g, '') : ''
  return rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !role || r.role === role)
    .filter((r) => !term || [r.name, r.email, r.businessName].some((v) => v.toLowerCase().includes(term)) || (digits.length >= 3 && r.mobile.replace(/\D/g, '').includes(digits)))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function validateContact(data, input, ownId = null) {
  const errors = {}
  const email = clean(input.email).toLowerCase()
  const mobile = normalizeMobile(input.mobile)
  if (!clean(input.name)) errors.name = 'Enter the owner name.'
  if (!EMAIL.test(email)) errors.email = 'Enter a valid email address.'
  else if (data.owners.some((o) => o.id !== ownId && o.email.toLowerCase() === email)) errors.email = 'This email already belongs to another owner.'
  if (!mobile) errors.mobile = 'Enter a 10-digit mobile number.'
  return { errors, fields: { name: clean(input.name), email, mobile } }
}

export function editOwner(data, id, input, now = new Date()) {
  const owner = data.owners.find((o) => o.id === id)
  if (!owner) return { errors: { name: 'Owner not found.' } }
  const { errors, fields } = validateContact(data, input, id)
  if (Object.keys(errors).length) return { errors }
  const next = { ...data, owners: data.owners.map((o) => (o.id === id ? { ...o, ...fields } : o)) }
  return { data: withActivity(next, now, [{ action: 'Owner edited', businessId: owner.businessId, ownerId: id, description: `Updated contact details for owner ${fields.name}` }]) }
}

export function setOwnerStatus(data, id, status, now = new Date()) {
  const owner = data.owners.find((o) => o.id === id)
  if (!owner || !OWNER_STATUSES.includes(status) || owner.status === status) return { errors: { status: `Owner is already ${status.toLowerCase()}.` } }
  const next = { ...data, owners: data.owners.map((o) => (o.id === id ? { ...o, status } : o)) }
  const word = status === 'Active' ? 'enabled' : 'disabled'
  return { data: withActivity(next, now, [{ action: `Owner ${word}`, businessId: owner.businessId, ownerId: id, description: `${word[0].toUpperCase()}${word.slice(1)} owner account: ${owner.name}` }]) }
}

// input: { mode: 'existing' | 'new', ownerId, name, email, mobile, reason, confirmed }
// The previous primary owner stays on record as a secondary owner.
export function transferOwnership(data, businessId, input, now = new Date()) {
  const business = data.businesses.find((b) => b.id === businessId)
  if (!business) return { errors: { reason: 'Business not found.' } }
  const errors = {}
  let owners = data.owners
  let target = null
  if (input.mode === 'new') {
    const check = validateContact(data, input)
    Object.assign(errors, check.errors)
    if (!Object.keys(check.errors).length) {
      target = { id: makeId(data.owners, 'OWN'), ...check.fields, businessId, createdOn: toISODate(now), status: 'Active' }
      owners = [...data.owners, target]
    }
  } else {
    target = data.owners.find((o) => o.id === input.ownerId && o.businessId === businessId)
    if (!target) errors.ownerId = 'Choose an owner of this business.'
    else if (target.id === business.ownerId) errors.ownerId = 'This owner is already the primary owner.'
    else if (target.status !== 'Active') errors.ownerId = 'Enable this owner before making them primary.'
  }
  if (!clean(input.reason)) errors.reason = 'Enter a reason for the transfer.'
  if (!input.confirmed) errors.confirmed = 'Confirm that you want to transfer ownership.'
  if (Object.keys(errors).length) return { errors }

  const previous = data.owners.find((o) => o.id === business.ownerId)
  const next = { ...data, owners, businesses: data.businesses.map((b) => (b.id === businessId ? { ...b, ownerId: target.id } : b)) }
  const description = `Transferred ownership of ${business.name} from ${previous?.name ?? 'no owner'} to ${target.name}. Reason: ${clean(input.reason)}`
  return { data: withActivity(next, now, [{ action: 'Ownership transferred', businessId, ownerId: target.id, description }]) }
}
