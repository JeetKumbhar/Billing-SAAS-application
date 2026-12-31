import MongoStore from 'connect-mongo'
import mongoose from 'mongoose'
import { createHasher } from './lib/hasher.js'
import { auditRepository } from './modules/audit/audit.repository.js'
import { counterRepository } from './modules/counters/counter.repository.js'
import { businessRepository } from './modules/businesses/business.repository.js'
import { membershipRepository } from './modules/memberships/membership.repository.js'
import { planRepository } from './modules/plans/plan.repository.js'
import { subscriptionRepository } from './modules/subscriptions/subscription.repository.js'
import { createUsageService } from './modules/subscriptions/usage.js'
import { userRepository } from './modules/users/user.repository.js'
import { pingDb } from './db/connection.js'
import { mongoUnitOfWork } from './db/uow.js'

// Wires the real (MongoDB-backed) dependencies. Call after connectDb().
export function buildDeps(config, logger) {
  const client = mongoose.connection.getClient()
  const store = (kind) =>
    MongoStore.create({
      client,
      collectionName: kind === 'admin' ? 'adminSessions' : 'sessions',
      ttl: Math.ceil(config.security[kind].absoluteMs / 1000),
      touchAfter: 60,
    })
  const memberships = membershipRepository
  return {
    config,
    logger,
    users: userRepository,
    memberships,
    plans: planRepository,
    subscriptions: subscriptionRepository,
    usage: createUsageService({ memberships }),
    businesses: businessRepository,
    audit: auditRepository,
    counters: counterRepository,
    hasher: createHasher(config.security.argon2),
    clock: { now: () => Date.now() },
    sessionStores: { business: store('business'), admin: store('admin') },
    uow: mongoUnitOfWork,
    ping: pingDb,
  }
}
