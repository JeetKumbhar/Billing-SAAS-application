import mongoose from 'mongoose'
import { loadConfig } from '../src/config/env.js'
import { connectDb, disconnectDb } from '../src/db/connection.js'
import { createLogger } from '../src/lib/logger.js'
import { AuditLog } from '../src/modules/audit/audit.model.js'
import { Business } from '../src/modules/businesses/business.model.js'
import { Category } from '../src/modules/catalogue/category.model.js'
import { Product } from '../src/modules/catalogue/product.model.js'
import { ImageCleanup } from '../src/modules/images/imageCleanup.model.js'
import { ImageUploadIntent } from '../src/modules/images/imageIntent.model.js'
import { Bill } from '../src/modules/bills/bill.model.js'
import { Customer } from '../src/modules/customers/customer.model.js'
import { StockMovement } from '../src/modules/inventory/stockMovement.model.js'
import { Counter } from '../src/modules/counters/counter.model.js'
import { Membership } from '../src/modules/memberships/membership.model.js'
import { Plan } from '../src/modules/plans/plan.model.js'
import { Subscription } from '../src/modules/subscriptions/subscription.model.js'
import { User } from '../src/modules/users/user.model.js'

const logger = createLogger({ level: 'info' })
const config = loadConfig()
await connectDb(config.mongoUri, logger)
for (const model of [User, Business, Membership, AuditLog, Plan, Subscription, Counter, Category, Product, ImageUploadIntent, ImageCleanup, StockMovement, Customer, Bill]) {
  await model.syncIndexes()
  logger.info({ collection: model.collection.name }, 'indexes synced')
}
await disconnectDb()
void mongoose
