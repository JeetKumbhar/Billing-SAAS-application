import session from 'express-session'
import request from 'supertest'
import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config/env.js'
import { createHasher } from '../../src/lib/hasher.js'
import { createLogger } from '../../src/lib/logger.js'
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

export async function createHarness({ envOver, hooks } = {}) {
  const time = { t: Date.now() }
  const config = loadConfig(baseEnv(envOver))
  const repos = createMemoryRepos({ now: () => time.t })
  const hasher = createHasher({ memoryCost: 1024, timeCost: 2, parallelism: 1 })
  const logLines = []
  const logger = createLogger({ level: 'info', stream: { write: (line) => logLines.push(line) } })

  const clock = { now: () => time.t }
  const deps = {
    config, logger, ...repos, hasher, clock,
    sessionStores: { business: new session.MemoryStore(), admin: new session.MemoryStore() },
    ping: async () => {},
    uow: repos.uow,
  }
  const app = createApp(deps, hooks)
  const passwordHash = await hasher.hash(PASSWORD)

  const make = {
    business(over = {}) { const b = { id: newId(), name: 'Demo Traders', slug: 'demo', status: 'ACTIVE', timezone: 'Asia/Kolkata', ...over }; repos.state.businesses.push(b); return b },
    user(over = {}) { const u = { id: newId(), name: 'Demo User', email: `u${repos.state.users.length}@demo.invalid`, passwordHash, platformRole: 'NONE', status: 'ACTIVE', sessionVersion: 0, failedLogins: 0, lockedUntil: null, mustChangePassword: false, ...over }; repos.state.users.push(u); return u },
    membership(user, business, over = {}) { const m = { id: newId(), userId: user.id, businessId: business.id, role: 'OWNER', isPrimaryOwner: true, status: 'ACTIVE', permissions: {}, history: [], ...over }; repos.state.memberships.push(m); return m },
  }
  const agent = () => request.agent(app)
  const post = (a, url, body) => a.post(url).set(HDR).send(body)
  const login = (a, identifier, password = PASSWORD, base = '/api/v1/auth') => post(a, `${base}/login`, { identifier, password })

  return { app, config, repos, deps, make, agent, post, login, time, logLines, request: () => request(app) }
}
