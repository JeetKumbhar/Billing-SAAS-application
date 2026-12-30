// Pure query builders, unit-tested against sample documents (see test/queries.test.js).
export const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const BUSINESS_SORT = { name: 'name', createdAt: 'createdAt', status: 'status' }

export function businessFilter({ search, status } = {}) {
  const filter = {}
  if (status) filter.status = status
  const text = String(search ?? '').trim()
  if (text) {
    const rx = { $regex: escapeRegex(text), $options: 'i' }
    filter.$or = [{ name: rx }, { slug: rx }, { legalName: rx }, { 'contact.mobile': rx }, { 'contact.email': rx }]
  }
  return filter
}

export function userFilter({ ids, search, status } = {}) {
  const filter = {}
  if (ids) filter._id = { $in: ids }
  if (status) filter.status = status
  const text = String(search ?? '').trim()
  if (text) {
    const rx = { $regex: escapeRegex(text), $options: 'i' }
    filter.$or = [{ name: rx }, { email: rx }, { mobile: rx }]
  }
  return filter
}

export function sortSpec(sort, order) {
  const dir = order === 'asc' ? 1 : -1
  return { [BUSINESS_SORT[sort] ?? 'createdAt']: dir, _id: dir }
}
