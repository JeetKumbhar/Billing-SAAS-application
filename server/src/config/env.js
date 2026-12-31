import { z } from 'zod'

const blank = (value) => (value === '' ? undefined : value)

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required').regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
    WEB_ORIGIN: z.url('WEB_ORIGIN must be a full URL such as http://localhost:5173'),
    COOKIE_DOMAIN: z.preprocess(blank, z.string().optional()),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CLOUDINARY_CLOUD_NAME: z.preprocess(blank, z.string().optional()),
    CLOUDINARY_API_KEY: z.preprocess(blank, z.string().optional()),
    CLOUDINARY_API_SECRET: z.preprocess(blank, z.string().optional()),
  })
  .superRefine((env, ctx) => {
    const cloud = [env.CLOUDINARY_CLOUD_NAME, env.CLOUDINARY_API_KEY, env.CLOUDINARY_API_SECRET]
    if (cloud.some(Boolean) && !cloud.every(Boolean)) {
      ctx.addIssue({ code: 'custom', path: ['CLOUDINARY_CLOUD_NAME'], message: 'Set all three Cloudinary variables or none' })
    }
    if (env.NODE_ENV === 'production') {
      if (!env.WEB_ORIGIN.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['WEB_ORIGIN'], message: 'must be https in production' })
      if (/replace-with|change-?me|example/i.test(env.SESSION_SECRET)) ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'looks like a placeholder' })
    }
  })

export class ConfigError extends Error {}

// Returns the validated settings or throws a ConfigError that lists problems WITHOUT printing secret values.
export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`)
    throw new ConfigError(`Invalid server configuration:\n${lines.join('\n')}`)
  }
  const e = parsed.data
  const production = e.NODE_ENV === 'production'
  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: production,
    port: e.PORT,
    mongoUri: e.MONGODB_URI,
    sessionSecret: e.SESSION_SECRET,
    webOrigin: new URL(e.WEB_ORIGIN).origin,
    cookieDomain: e.COOKIE_DOMAIN,
    trustProxy: e.TRUST_PROXY,
    logLevel: e.LOG_LEVEL,
    cloudinary: e.CLOUDINARY_CLOUD_NAME
      ? { cloudName: e.CLOUDINARY_CLOUD_NAME, apiKey: e.CLOUDINARY_API_KEY, apiSecret: e.CLOUDINARY_API_SECRET }
      : null,
    security: Object.freeze({
      business: { idleMs: 12 * 3600e3, absoluteMs: 7 * 24 * 3600e3, cookieName: 'billora_sid' },
      admin: { idleMs: 30 * 60e3, absoluteMs: 8 * 3600e3, cookieName: 'billora_admin' },
      maxFailedLogins: 5,
      subscription: { graceDays: 7, expiringSoonDays: 7 },
      lockMs: 15 * 60e3,
      loginRatePerMinute: 20,
      minPasswordLength: 10,
      argon2: production ? { memoryCost: 19456, timeCost: 2, parallelism: 1 } : { memoryCost: 4096, timeCost: 2, parallelism: 1 },
    }),
  })
}
