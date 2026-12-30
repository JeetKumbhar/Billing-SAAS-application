// Development only: one FICTIONAL business and owner. Password comes from SEED_OWNER_PASSWORD (never printed).
import { loadConfig } from '../src/config/env.js'
import { connectDb, disconnectDb } from '../src/db/connection.js'
import { createHasher } from '../src/lib/hasher.js'
import { createLogger } from '../src/lib/logger.js'
import { Business } from '../src/modules/businesses/business.model.js'
import { Membership } from '../src/modules/memberships/membership.model.js'
import { User } from '../src/modules/users/user.model.js'

const config = loadConfig()
if (config.isProduction) throw new Error('seed:dev refuses to run in production.')
const password = process.env.SEED_OWNER_PASSWORD ?? ''
if (password.length < config.security.minPasswordLength) throw new Error('Set SEED_OWNER_PASSWORD (at least 10 characters).')

await connectDb(config.mongoUri, createLogger({ level: 'warn' }))
let business = await Business.findOne({ slug: 'demo-traders' })
business ??= await Business.create({ name: 'Demo Traders (fictional)', slug: 'demo-traders', status: 'ACTIVE' })
let owner = await User.findOne({ email: 'owner@demo.invalid' })
owner ??= await User.create({ name: 'Demo Owner', email: 'owner@demo.invalid', passwordHash: await createHasher(config.security.argon2).hash(password) })
await Membership.updateOne(
  { userId: owner._id, businessId: business._id },
  { $setOnInsert: { role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', joinedAt: new Date() } },
  { upsert: true },
)
console.log('Seeded fictional business "demo-traders" with owner owner@demo.invalid')
await disconnectDb()
