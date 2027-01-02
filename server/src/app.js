import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import { authenticate, requireAuth, requirePasswordChanged, tenantContext } from './middleware/auth.js'
import { errorHandler, notFoundHandler, rejectClientBusinessId, requestId, requireCustomHeader } from './middleware/core.js'
import { errors } from './lib/errors.js'
import { createSessionMiddleware } from './middleware/session.js'
import { createAdminRouter } from './modules/admin/admin.routes.js'
import { createAuthRouter } from './modules/auth/auth.routes.js'
import { createAuthService } from './modules/auth/auth.service.js'
import { createCatalogueRouter } from './modules/catalogue/catalogue.routes.js'
import { createBillRouter } from './modules/bills/bill.routes.js'
import { createCustomerRouter } from './modules/customers/customer.routes.js'
import { createInventoryRouter } from './modules/inventory/inventory.routes.js'
import { createEntitlementsRouter } from './modules/subscriptions/entitlements.routes.js'
import { requireWriteAccess } from './modules/subscriptions/entitlements.js'

/**
 * Builds the Express app. It never opens a port or a database connection, so tests can import it.
 * deps: config, logger, users, memberships, businesses, audit, hasher, clock, sessionStores {business, admin}, ping()
 * hooks: registerBusinessRoutes(router), registerAdminRoutes(router) let later phases (and tests) add routes
 *        behind the same authentication and tenant middleware.
 */
export function createApp(deps, hooks = {}) {
  const { config, logger } = deps
  const service = createAuthService(deps)
  const full = { ...deps, service }

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)

  app.use(requestId)
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  )
  app.use(helmet())
  app.use(
    cors({
      origin: (origin, done) => done(null, !origin || origin === config.webOrigin ? config.webOrigin : false),
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Requested-With', 'Idempotency-Key'],
      maxAge: 600,
    }),
  )
  app.use(express.json({ limit: '1mb' }))

  app.get('/health', (_req, res) => res.json({ status: 'ok' }))
  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.ping()
      res.json({ status: 'ready' })
    } catch {
      res.status(503).json({ status: 'unavailable' })
    }
  })

  const api = express.Router()
  api.use(requireCustomHeader)

  // Platform Admin group: its own cookie, shorter timeouts, admin role required.
  const admin = express.Router()
  admin.use(createSessionMiddleware({ config, kind: 'admin', store: deps.sessionStores.admin }))
  admin.use(authenticate(deps, 'admin'))
  admin.use('/auth', createAuthRouter(full, 'admin'))
  const adminProtected = express.Router()
  adminProtected.use(requireAuth)
  adminProtected.use(createAdminRouter(full))
  hooks.registerAdminRoutes?.(adminProtected)
  admin.use(adminProtected)
  admin.use((_req, _res, next) => next(errors.notFound('Route not found.')))
  api.use('/admin', admin)

  // Business group: business session, then the active business comes from the session membership.
  const business = express.Router()
  business.use(createSessionMiddleware({ config, kind: 'business', store: deps.sessionStores.business }))
  business.use(authenticate(deps, 'business'))
  business.use('/auth', createAuthRouter(full, 'business'))
  const tenant = express.Router()
  tenant.use(requireAuth, rejectClientBusinessId, tenantContext(deps), requirePasswordChanged, requireWriteAccess)
  tenant.use(createEntitlementsRouter(full))
  tenant.use(createCatalogueRouter(full))
  tenant.use(createInventoryRouter(full))
  tenant.use(createCustomerRouter(full))
  tenant.use(createBillRouter(full))
  hooks.registerBusinessRoutes?.(tenant)
  business.use(tenant)
  api.use(business)

  app.use('/api/v1', api)
  app.use(notFoundHandler)
  app.use(errorHandler(logger))
  return app
}
