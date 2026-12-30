import { User } from './user.model.js'

const toUser = (doc) => {
  if (!doc) return null
  const o = doc.toObject ? doc.toObject() : doc
  return { ...o, id: String(o._id), _id: undefined }
}

// All repositories expose plain objects ({ id, ... }) so services never depend on Mongoose documents.
export const userRepository = {
  async findById(id) {
    if (!/^[a-f\d]{24}$/i.test(String(id))) return null
    return toUser(await User.findById(id).select('+passwordHash'))
  },
  async findByIdentifier({ type, value }) {
    return toUser(await User.findOne({ [type]: value }).select('+passwordHash'))
  },
  async create(data) {
    const doc = await User.create(data)
    return toUser(await User.findById(doc._id).select('+passwordHash'))
  },
  async registerFailedLogin(id, { now, max, lockMs }) {
    const updated = await User.findByIdAndUpdate(id, { $inc: { failedLogins: 1 } }, { new: true }).select('+passwordHash')
    if (updated.failedLogins >= max) {
      const locked = await User.findByIdAndUpdate(id, { $set: { failedLogins: 0, lockedUntil: new Date(now + lockMs) } }, { new: true }).select('+passwordHash')
      return toUser(locked)
    }
    return toUser(updated)
  },
  async markLoginSuccess(id, now) {
    return toUser(await User.findByIdAndUpdate(id, { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(now) } }, { new: true }).select('+passwordHash'))
  },
  // Changing the password also bumps sessionVersion, which signs the user out everywhere.
  async setPassword(id, passwordHash) {
    return toUser(
      await User.findByIdAndUpdate(id, { $set: { passwordHash, mustChangePassword: false }, $inc: { sessionVersion: 1 } }, { new: true }).select('+passwordHash'),
    )
  },
}
