import pino from 'pino'

// Anything that could carry a secret is removed before it reaches a log line.
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.apiSecret',
  '*.signature',
  '*.token',
]

export function createLogger({ level = 'info', stream } = {}) {
  return pino({ level, redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, stream)
}
