import { User } from './user.model.js'
import { sortSpec, userFilter } from '../businesses/business.queries.js'
import { trustFilter } from '../../lib/trust.js'

const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const toUser = (doc) => {
  if (!doc) return null
  const o = doc.toObject ? doc.toObject() : doc
  return { ...o, id: String(o._id), _id: undefined }
}
const sess = (opts) => (opts?.session ? { session: opts.session } : {})
const withHash = (query, opts) => query.select('+passwordHash').session(opts?.session ?? null)

// All repositories return plain objects ({ id, ... }) so services never depend on Mongoose documents.
export const userRepository = {
  async findById(id, opts) {
    if (!isId(id)) return null
    return toUser(await withHash(User.findById(id), opts))
  },
  async findManyByIds(ids, opts) {
    return (await User.find(trustFilter({ _id: { $in: ids } })).session(opts?.session ?? null)).map(toUser)
  },
  async findByIdentifier({ type, value }, opts) {
    return toUser(await withHash(User.findOne({ [type]: value }), opts))
  },
  async create(data, opts) {
    const [doc] = await User.create([data], sess(opts))
    return toUser(await withHash(User.findById(doc._id), opts))
  },
  async update(id, patch, opts) {
    return toUser(await withHash(User.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true, ...sess(opts) }), opts))
  },
  async list({ ids, search, status, sort, order, page, pageSize }) {
    const filter = trustFilter(userFilter({ ids, search, status }))
    const [items, total] = await Promise.all([
      User.find(filter).sort(sortSpec(sort, order)).skip((page - 1) * pageSize).limit(pageSize),
      User.countDocuments(filter),
    ])
    return { items: items.map(toUser), total }
  },
  async registerFailedLogin(id, { now, max, lockMs }) {
    const updated = await withHash(User.findByIdAndUpdate(id, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' }))
    if (updated.failedLogins >= max) {
      return toUser(await withHash(User.findByIdAndUpdate(id, { $set: { failedLogins: 0, lockedUntil: new Date(now + lockMs) } }, { returnDocument: 'after' })))
    }
    return toUser(updated)
  },
  async markLoginSuccess(id, now) {
    return toUser(await withHash(User.findByIdAndUpdate(id, { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(now) } }, { returnDocument: 'after' })))
  },
  // Changing the password also bumps sessionVersion (signs the user out everywhere) and clears any lock.
  async setPassword(id, passwordHash, { mustChange = false } = {}, opts) {
    return toUser(
      await withHash(
        User.findByIdAndUpdate(id, { $set: { passwordHash, mustChangePassword: mustChange, failedLogins: 0, lockedUntil: null }, $inc: { sessionVersion: 1 } }, { returnDocument: 'after', ...sess(opts) }),
        opts,
      ),
    )
  },
  async setStatus(id, { status, reason, now }, opts) {
    const set = status === 'DISABLED' ? { status, disabledAt: new Date(now), disabledReason: reason ?? null } : { status, disabledAt: null, disabledReason: null }
    return toUser(await withHash(User.findByIdAndUpdate(id, { $set: set, $inc: { sessionVersion: 1 } }, { returnDocument: 'after', ...sess(opts) }), opts))
  },
  async bumpSessionVersion(id, opts) {
    return toUser(await withHash(User.findByIdAndUpdate(id, { $inc: { sessionVersion: 1 } }, { returnDocument: 'after', ...sess(opts) }), opts))
  },
}
