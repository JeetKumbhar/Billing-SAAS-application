import MongoStore from 'connect-mongo'
import mongoose from 'mongoose'
import { createCloudinaryClient } from './modules/images/cloudinary.js'
import { createHasher } from './lib/hasher.js'
import { categoryRepository } from './modules/catalogue/category.repository.js'
import { productRepository } from './modules/catalogue/product.repository.js'
import { billRepository } from './modules/bills/bill.repository.js'
import { billProductGuard, createCustomerHistory, createSalesHistory } from './modules/bills/bill.integration.js'
import { registerBillUsage } from './modules/bills/bill.service.js'
import { customerRepository } from './modules/customers/customer.repository.js'
import { stockMovementRepository } from './modules/inventory/stock.repository.js'
import { stockProductGuard } from './modules/inventory/stock.ledger.js'
import { registerCatalogueUsage } from './modules/catalogue/catalogue.service.js'
import { imageCleanupRepository, imageIntentRepository } from './modules/images/images.repository.js'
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
  const usage = createUsageService({ memberships })
  registerCatalogueUsage({ usage, products: productRepository })
  const clock = { now: () => Date.now() }
  registerBillUsage({ usage, bills: billRepository, clock, businesses: businessRepository })
  return {
    config,
    logger,
    users: userRepository,
    memberships,
    plans: planRepository,
    subscriptions: subscriptionRepository,
    usage,
    categories: categoryRepository,
    products: productRepository,
    imageIntents: imageIntentRepository,
    imageCleanup: imageCleanupRepository,
    cloudinary: config.cloudinary ? createCloudinaryClient(config.cloudinary) : null,
    customers: customerRepository,
    stockMovements: stockMovementRepository,
    bills: billRepository,
    salesHistory: createSalesHistory(billRepository),
    customerHistory: createCustomerHistory(billRepository),
    productGuards: [stockProductGuard(stockMovementRepository), billProductGuard(billRepository)],
    businesses: businessRepository,
    audit: auditRepository,
    counters: counterRepository,
    hasher: createHasher(config.security.argon2),
    clock,
    sessionStores: { business: store('business'), admin: store('admin') },
    uow: mongoUnitOfWork,
    ping: pingDb,
  }
}
