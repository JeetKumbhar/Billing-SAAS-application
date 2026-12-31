import { Plan } from './plan.model.js'
import { trustFilter } from '../../lib/trust.js'

const isId = (id) => /^[a-f\d]{24}$/i.test(String(id))
const toP = (doc) => (doc ? { ...doc.toObject(), id: String(doc._id), _id: undefined } : null)
const sess = (opts) => (opts?.session ? { session: opts.session } : {})

export const planRepository = {
  async findById(id, opts) {
    if (!isId(id)) return null
    return toP(await Plan.findById(id).session(opts?.session ?? null))
  },
  async findManyByIds(ids) {
    return (await Plan.find(trustFilter({ _id: { $in: ids } }))).map(toP)
  },
  async latestByCode(code, opts) {
    return toP(await Plan.findOne({ code }).sort({ version: -1 }).session(opts?.session ?? null))
  },
  async versionsByCode(code) {
    return (await Plan.find({ code }).sort({ version: -1 })).map(toP)
  },
  async create(data, opts) {
    const [doc] = await Plan.create([data], sess(opts))
    return toP(doc)
  },
  // Plans are few, so the newest version of each code is picked in memory.
  async listAll({ status } = {}) {
    return (await Plan.find(status ? { status } : {}).sort({ code: 1, version: -1 })).map(toP)
  },
  async setStatusForCode(code, status, opts) {
    await Plan.updateMany({ code }, { $set: { status } }, sess(opts))
  },
}
