import session from 'express-session'
import request from 'supertest'
import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config/env.js'
import { createHasher } from '../../src/lib/hasher.js'
import { createLogger } from '../../src/lib/logger.js'
import { createUsageService } from '../../src/modules/subscriptions/usage.js'
import { createMemoryBills } from './memoryBills.js'
import { billProductGuard, createCustomerHistory, createSalesHistory } from '../../src/modules/bills/bill.integration.js'
import { registerBillUsage } from '../../src/modules/bills/bill.service.js'
import { createMemoryCustomers } from './memoryCustomers.js'
import { createMemoryInventory } from './memoryInventory.js'
import { stockProductGuard } from '../../src/modules/inventory/stock.ledger.js'
import { registerCatalogueUsage } from '../../src/modules/catalogue/catalogue.service.js'
import { createMemoryCatalogue, createFakeCloudinary } from './memoryCatalogue.js'
import { createMemoryRepos, newId } from './memoryRepos.js'

export const PASSWORD = 'correct-horse-battery'
export const HDR = { 'X-Requested-With': 'billora' }

export function baseEnv(over = {}) {
  return {
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/test',
    SESSION_SECRET: 'x'.repeat(40),
    WEB_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'info',
    ...over,
  }
}

export async function createHarness({ envOver, hooks, cloud = true, extraDeps = {} } = {}) {
  const time = { t: Date.now() }
  const config = loadConfig(baseEnv(envOver))
  const repos = createMemoryRepos({ now: () => time.t })
  const hasher = createHasher({ memoryCost: 1024, timeCost: 2, parallelism: 1 })
  const logLines = []
  const logger = createLogger({ level: 'info', stream: { write: (line) => logLines.push(line) } })

  const clock = { now: () => time.t }
  const catalogue = createMemoryCatalogue(repos.state, () => time.t)
  const inventory = createMemoryInventory(repos.state)
  const customers = createMemoryCustomers(repos.state, () => time.t)
  const billsRepo = createMemoryBills(repos.state, () => time.t).bills
  const cloudinary = cloud ? createFakeCloudinary() : null
  const deps = {
    config, logger, ...repos, ...catalogue, ...inventory, ...customers, bills: billsRepo, salesHistory: createSalesHistory(billsRepo), customerHistory: createCustomerHistory(billsRepo), cloudinary, productGuards: [stockProductGuard(inventory.stockMovements), billProductGuard(billsRepo)], ...extraDeps, hasher, clock,
    sessionStores: { business: new session.MemoryStore(), admin: new session.MemoryStore() },
    ping: async () => {},
    uow: repos.uow,
    usage: createUsageService({ memberships: repos.memberships }),
  }
  registerCatalogueUsage({ usage: deps.usage, products: deps.products })
  registerBillUsage({ usage: deps.usage, bills: deps.bills, clock: deps.clock, businesses: deps.businesses })
  const app = createApp(deps, hooks)
  const passwordHash = await hasher.hash(PASSWORD)

  const make = {
    business(over = {}) { const b = { id: newId(), name: 'Demo Traders', slug: 'demo', status: 'ACTIVE', timezone: 'Asia/Kolkata', statusHistory: [], primaryOwnerMembershipId: null, ...over }; repos.state.businesses.push(b); return b },
    user(over = {}) { const u = { id: newId(), name: 'Demo User', email: `u${repos.state.users.length}@demo.invalid`, passwordHash, platformRole: 'NONE', status: 'ACTIVE', sessionVersion: 0, failedLogins: 0, lockedUntil: null, mustChangePassword: false, ...over }; repos.state.users.push(u); return u },
    membership(user, business, over = {}) { const m = { id: newId(), userId: user.id, businessId: business.id, role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', permissions: {}, history: [], ...over }; repos.state.memberships.push(m); return m },
  }
  make.plan = (over = {}) => {
    const p = { id: newId(), code: 'basic', version: 1, name: 'Basic', status: 'ACTIVE', priceMinor: 99900, interval: 'MONTH', limits: { maxProducts: 100, maxStaff: 2, maxBillsPerMonth: null, maxImageStorageMb: 50 }, features: { inventory: true, gst: true, productImages: true, reports: false, whatsapp: false }, createdAt: new Date(time.t), ...over }
    repos.state.plans.push(p)
    return p
  }
  make.subscription = (business, over = {}) => {
    const plan = over.plan ?? make.plan({ code: `p${repos.state.plans.length}` })
    const expiresAt = over.expiresAt ?? new Date(time.t + 90 * 86_400_000)
    const s = { id: newId(), businessId: business.id, status: 'ACTIVE', planSnapshot: { planId: plan.id, code: plan.code, version: plan.version, name: plan.name, priceMinor: plan.priceMinor, interval: plan.interval, limits: plan.limits, features: plan.features }, startsAt: new Date(time.t), expiresAt, graceUntil: new Date(expiresAt.getTime() + 7 * 86_400_000), history: [], manualPaymentNotes: [], version: 0, ...over }
    delete s.plan
    repos.state.subscriptions.push(s)
    return s
  }
  const agent = () => request.agent(app)
  const post = (a, url, body) => a.post(url).set(HDR).send(body)
  const login = (a, identifier, password = PASSWORD, base = '/api/v1/auth') => post(a, `${base}/login`, { identifier, password })

  return { app, config, repos, deps, cloudinary, make, agent, post, login, time, logLines, request: () => request(app) }
}
