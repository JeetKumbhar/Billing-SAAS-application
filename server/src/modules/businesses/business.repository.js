import { Business } from './business.model.js'

const toB = (doc) => {
  if (!doc) return null
  const o = doc.toObject()
  return { ...o, id: String(o._id), _id: undefined }
}

export const businessRepository = {
  async findById(id) {
    if (!/^[a-f\d]{24}$/i.test(String(id))) return null
    return toB(await Business.findById(id))
  },
  async findManyByIds(ids) {
    return (await Business.find({ _id: { $in: ids } })).map(toB)
  },
}
