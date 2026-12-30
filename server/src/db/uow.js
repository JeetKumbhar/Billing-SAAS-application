import mongoose from 'mongoose'

// Unit of work: runs fn(session) inside a MongoDB transaction (retried automatically on transient conflicts).
export const mongoUnitOfWork = {
  async run(fn) {
    const session = await mongoose.startSession()
    try {
      let result
      await session.withTransaction(async () => { result = await fn(session) })
      return result
    } finally {
      await session.endSession()
    }
  },
}
