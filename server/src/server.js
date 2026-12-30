import { createApp } from './app.js'
import { loadConfig } from './config/env.js'
import { connectDb, disconnectDb } from './db/connection.js'
import { buildDeps } from './deps.js'
import { createLogger } from './lib/logger.js'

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

const app = createApp(buildDeps(config, logger))
const server = app.listen(config.port, () => logger.info({ port: config.port, env: config.env }, 'API listening'))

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
