import { createApp } from './app.js'
import { loadConfig } from './config/env.js'
import { connectDb, disconnectDb } from './db/connection.js'
import { buildDeps } from './deps.js'
import { createLogger } from './lib/logger.js'
import { createImagesService } from './modules/images/images.service.js'
import { createSubscriptionService } from './modules/subscriptions/subscription.service.js'

let config
try {
  config = loadConfig()
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

const logger = createLogger({ level: config.logLevel })

try {
  await connectDb(config.mongoUri, logger)
} catch (err) {
  logger.fatal({ err: { message: err.message } }, 'could not connect to the database')
  process.exit(1)
}

const deps = buildDeps(config, logger)
const app = createApp(deps)
const server = app.listen(config.port, () => logger.info({ port: config.port, env: config.env }, 'API listening'))

// Marks lapsed subscriptions EXPIRED every 15 minutes. Access is also computed live, so this only keeps stored status and alerts tidy.
const sweeper = setInterval(async () => {
  try {
    const { expired } = await createSubscriptionService(deps).sweepExpired()
    if (expired) logger.info({ expired }, 'subscriptions expired')
  } catch (err) {
    logger.error({ err }, 'subscription sweep failed')
  }
}, 15 * 60_000)
sweeper.unref()

// Image housekeeping every 15 minutes: expire abandoned upload intents and retry queued Cloudinary deletions.
const imageSweeper = setInterval(async () => {
  try {
    const r = await createImagesService(deps).sweep()
    if (r.expiredIntents || r.deleted) logger.info(r, 'image cleanup ran')
  } catch (err) {
    logger.error({ err: err.message }, 'image cleanup failed')
  }
}, 15 * 60_000)
imageSweeper.unref()

let closing = false
async function shutdown(signal) {
  if (closing) return
  closing = true
  logger.info({ signal }, 'shutting down')
  const timer = setTimeout(() => process.exit(1), 10_000)
  timer.unref()
  server.close(async () => {
    await disconnectDb()
    process.exit(0)
  })
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandled rejection'))
