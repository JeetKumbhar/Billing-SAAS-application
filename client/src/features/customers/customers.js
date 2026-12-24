import { gstinError, normalizeGstin, stateName } from '../gst/gst.js'

// Customer rules. A "draft" is a customer that is validated but not yet saved.
const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
const digits = (value) => String(value ?? '').replace(/\D/g, '')

// Accepts 10 digits with an optional +91 or 91 prefix.
export function normalizeMobile(value) {
  if (!/^\+?[\d\s-]+$/.test(clean(value))) return null
  let number = digits(value)
  if (number.length === 12 && number.startsWith('91')) number = number.slice(2)
  return number.length === 10 ? `+91 ${number.slice(0, 5)} ${number.slice(5)}` : null
}

export function validateCustomer(customers, input) {
  const name = clean(input.name)
  const mobile = normalizeMobile(input.mobile)
  const errors = {}
  if (!name) errors.name = 'Enter the customer name.'
  if (!mobile) errors.mobile = 'Enter a 10-digit mobile number.'
  else {
    const owner = customers.find((c) => c.id !== input.id && c.mobile === mobile)
    if (owner) errors.mobile = `Already used by ${owner.name}.`
  }
  // GST details are optional, but when given they must be valid.
  const gstin = normalizeGstin(input.gstin)
  const stateCode = clean(input.stateCode)
  if (gstin) {
    const problem = gstinError(gstin)
    if (problem) errors.gstin = problem
    else if (stateCode && stateCode !== gstin.slice(0, 2)) errors.stateCode = 'The state must match the first two digits of the GSTIN.'
  }
  if (stateCode && !stateName(stateCode)) errors.stateCode = 'Choose a valid state.'
  if (Object.keys(errors).length) return { errors }
  return {
    customer: { name, mobile, address: clean(input.address), billingAddress: clean(input.billingAddress), gstin, stateCode: stateCode || gstin.slice(0, 2) },
  }
}

export function saveCustomer(data, input) {
  const { customer, errors } = validateCustomer(data.customers, input)
  if (errors) return { errors }
  const id = input.id ?? `cus-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
  const customers = input.id
    ? data.customers.map((c) => (c.id === id ? { ...c, ...customer } : c))
    : [...data.customers, { id, ...customer }]
  return { data: { ...data, customers }, id }
}

// Matches by name, or by mobile once 3 or more digits are typed.
export function searchCustomers(customers, search) {
  const term = clean(search).toLowerCase()
  if (!term) return customers
  const number = /^\+?[\d\s-]+$/.test(term) ? digits(term) : ''
  return customers.filter((c) => c.name.toLowerCase().includes(term) || (number.length >= 3 && digits(c.mobile).includes(number)))
}
