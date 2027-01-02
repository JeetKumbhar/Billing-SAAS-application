import { escapeRegex } from '../businesses/business.queries.js'

// Pure filter builder (tested with mingo). businessId is added by the repository, never here.
// search: matches the bill number, the customer's name, or (3+ digits) the customer's mobile, all from the saved snapshot.
export function billFilter({ search, status, paymentStatus, invoiceType, customerId, from, to } = {}) {
  const f = {}
  if (status) f.status = status
  if (paymentStatus) f.paymentStatus = paymentStatus
  if (invoiceType) f.invoiceType = invoiceType
  if (customerId) f.customerId = customerId
  if (from || to) f.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) }
  const text = String(search ?? '').trim()
  if (text) {
    const rx = { $regex: escapeRegex(text), $options: 'i' }
    const digits = text.replace(/\D/g, '')
    f.$or = [{ number: rx }, { 'customerSnapshot.name': rx }, ...(/^[\d\s+-]+$/.test(text) && digits.length >= 3 ? [{ 'customerSnapshot.mobile': { $regex: escapeRegex(digits) } }] : [])]
  }
  return f
}
export const sortSpec = (sort) => (sort === 'oldest' ? { date: 1, numberSeq: 1, _id: 1 } : { date: -1, numberSeq: -1, _id: -1 })

export const flattenAddress = (a = {}) => [a.line1, a.line2, a.city, a.district, a.state, a.pincode].filter(Boolean).join(', ')
