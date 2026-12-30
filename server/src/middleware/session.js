import session from 'express-session'

// One session middleware per route group, each with its own cookie name and timeouts.
export function createSessionMiddleware({ config, kind, store }) {
  const limits = config.security[kind]
  return session({
    name: limits.cookieName,
    secret: config.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: config.isProduction,
      sameSite: 'lax',
      maxAge: limits.idleMs,
      path: '/',
      ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
    },
  })
}

export const cookieOptions = (config, kind) => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: 'lax',
  path: '/',
  ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
  name: config.security[kind].cookieName,
})

const call = (fn) => new Promise((resolve, reject) => fn((err) => (err ? reject(err) : resolve())))

export const regenerateSession = (req) => call((cb) => req.session.regenerate(cb))
export const saveSession = (req) => call((cb) => req.session.save(cb))
export const destroySession = (req) => (req.session ? call((cb) => req.session.destroy(cb)) : Promise.resolve())

// New session ID on every sign-in or privilege change (prevents session fixation).
export async function startSession(req, { userId, sessionVersion, createdAt, membershipId }) {
  await regenerateSession(req)
  req.session.userId = userId
  req.session.sv = sessionVersion
  req.session.createdAt = createdAt
  if (membershipId) req.session.membershipId = membershipId
  await saveSession(req)
}
