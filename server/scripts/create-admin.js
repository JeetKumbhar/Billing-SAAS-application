// Creates the first platform Admin. The password comes from ADMIN_PASSWORD and is never printed.
//   ADMIN_NAME="Your Name" ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='long-password' npm run create-admin
import { loadConfig } from '../src/config/env.js'
import { connectDb, disconnectDb } from '../src/db/connection.js'
import { createHasher } from '../src/lib/hasher.js'
import { normalizeIdentifier } from '../src/lib/identity.js'
import { createLogger } from '../src/lib/logger.js'
import { User } from '../src/modules/users/user.model.js'

const config = loadConfig()
const email = normalizeIdentifier(process.env.ADMIN_EMAIL)
const name = (process.env.ADMIN_NAME ?? '').trim()
const password = process.env.ADMIN_PASSWORD ?? ''
if (!email || email.type !== 'email') throw new Error('Set ADMIN_EMAIL to a valid email address.')
if (!name) throw new Error('Set ADMIN_NAME.')
if (password.length < config.security.minPasswordLength) throw new Error(`ADMIN_PASSWORD must be at least ${config.security.minPasswordLength} characters.`)

await connectDb(config.mongoUri, createLogger({ level: 'warn' }))
if (await User.exists({ email: email.value })) {
  console.log('An account with this email already exists. Nothing changed.')
} else {
  const passwordHash = await createHasher(config.security.argon2).hash(password)
  await User.create({ name, email: email.value, passwordHash, platformRole: 'ADMIN' })
  console.log(`Admin created for ${email.value}.`)
}
await disconnectDb()
