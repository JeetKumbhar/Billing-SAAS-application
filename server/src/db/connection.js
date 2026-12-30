import mongoose from 'mongoose'

export async function connectDb(uri, logger) {
  mongoose.set('strictQuery', true)
  mongoose.set('sanitizeFilter', true)
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: false })
  logger.info('database connected')
  return mongoose.connection
}

export const pingDb = async () => {
  if (mongoose.connection.readyState !== 1) throw new Error('database not connected')
  await mongoose.connection.db.admin().ping()
}

export const disconnectDb = () => mongoose.disconnect()
