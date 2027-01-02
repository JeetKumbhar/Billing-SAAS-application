// Development only: one FICTIONAL business and owner. Password comes from SEED_OWNER_PASSWORD (never printed).
import { loadConfig } from '../src/config/env.js'
import { connectDb, disconnectDb } from '../src/db/connection.js'
import { createHasher } from '../src/lib/hasher.js'
import { createLogger } from '../src/lib/logger.js'
import { Business } from '../src/modules/businesses/business.model.js'
import { Membership } from '../src/modules/memberships/membership.model.js'
import { Plan } from '../src/modules/plans/plan.model.js'
import { Subscription } from '../src/modules/subscriptions/subscription.model.js'
import { User } from '../src/modules/users/user.model.js'

const config = loadConfig()
if (config.isProduction) throw new Error('seed:dev refuses to run in production.')
const password = process.env.SEED_OWNER_PASSWORD ?? ''
if (password.length < config.security.minPasswordLength) throw new Error('Set SEED_OWNER_PASSWORD (at least 10 characters).')

await connectDb(config.mongoUri, createLogger({ level: 'warn' }))
let business = await Business.findOne({ slug: 'demo-traders' })
business ??= await Business.create({ name: 'Demo Traders (fictional)', slug: 'demo-traders', status: 'ACTIVE' })
// Fictional seller details so the demo business can issue GST and Non-GST bills. Not a real GSTIN, PAN or bank account.
// Only filled in when still empty, so owner edits (Phase 28) are never overwritten.
if (!business.gst?.gstin) {
  await Business.updateOne({ _id: business._id }, { $set: {
    proprietor: 'Demo Proprietor', tagline: 'Building materials (fictional)',
    invoice: { prefix: 'DT', paymentTerms: 'Payment due as agreed.', lateInterestClause: '', notes: '' },
    bank: { bankName: 'Demo Bank', accountMasked: 'XXXX0000', ifsc: 'DEMO0000000' },
    gst: { enabled: true, gstin: '27ABCDE1234F1Z5', legalName: 'Demo Traders (fictional)', address: '1 Demo Road, Pune, Maharashtra', stateCode: '27' },
  } })
}
let owner = await User.findOne({ email: 'owner@demo.invalid' })
owner ??= await User.create({ name: 'Demo Owner', email: 'owner@demo.invalid', passwordHash: await createHasher(config.security.argon2).hash(password) })
await Membership.updateOne(
  { userId: owner._id, businessId: business._id },
  { $setOnInsert: { role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', joinedAt: new Date() } },
  { upsert: true },
)
const membership = await Membership.findOne({ userId: owner._id, businessId: business._id })
if (!business.primaryOwnerMembershipId) await Business.updateOne({ _id: business._id }, { $set: { primaryOwnerMembershipId: membership._id } })

// A dev plan and a one-year subscription so the demo business is not read-only. Skipped if one already exists.
const DAY = 86_400_000
let plan = await Plan.findOne({ code: 'dev-standard', version: 1 })
plan ??= await Plan.create({
  code: 'dev-standard', version: 1, name: 'Dev Standard (fictional)', status: 'ACTIVE', priceMinor: 0, interval: 'YEAR',
  limits: { maxProducts: 500, maxStaff: 5, maxBillsPerMonth: null, maxImageStorageMb: 200 },
  features: { inventory: true, gst: true, productImages: true, reports: true, whatsapp: false },
})
if (!(await Subscription.exists({ businessId: business._id }))) {
  const now = Date.now()
  await Subscription.create({
    businessId: business._id, status: 'ACTIVE', startsAt: new Date(now), expiresAt: new Date(now + 365 * DAY), graceUntil: new Date(now + 372 * DAY),
    planSnapshot: { planId: plan._id, code: plan.code, version: plan.version, name: plan.name, priceMinor: plan.priceMinor, interval: plan.interval, limits: plan.limits, features: plan.features },
    history: [{ event: 'seed', at: new Date(now) }],
  })
}
console.log('Seeded fictional business "demo-traders" with owner owner@demo.invalid and a one-year dev subscription')
await disconnectDb()
