import { randomUUID } from 'node:crypto'
import { ZodError } from 'zod'
import { AppError, errors } from '../lib/errors.js'

export function requestId(req, res, next) {
  req.id = randomUUID()
  res.setHeader('X-Request-Id', req.id)
  next()
}

// State-changing calls must carry a custom header. Browsers cannot add it on a cross-site form post,
// and CORS only allows it from WEB_ORIGIN, so this is a second layer behind SameSite cookies.
export function requireCustomHeader(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.get('x-requested-with') !== 'billora') return next(errors.csrf())
  next()
}

// Tenant routes never accept a client-chosen business. A businessId anywhere in the request (at any depth, in any
// letter case) is refused, so it cannot be smuggled inside a nested object or an array.
const hasBusinessId = (value, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 8) return false
  if (Array.isArray(value)) return value.some((v) => hasBusinessId(v, depth + 1))
  return Object.entries(value).some(([k, v]) => k.toLowerCase() === 'businessid' || hasBusinessId(v, depth + 1))
}
export function rejectClientBusinessId(req, _res, next) {
  if (hasBusinessId(req.body) || hasBusinessId(req.query)) {
    return next(errors.validation({ businessId: 'Do not send businessId. The server uses your signed-in business.' }))
  }
  next()
}

// validate({ body, query, params }) with Zod schemas; parsed results are placed on req.valid.
export function validate(schemas) {
  return (req, _res, next) => {
    try {
      req.valid = {}
      for (const part of ['params', 'query', 'body']) {
        if (schemas[part]) req.valid[part] = schemas[part].parse(part === 'body' ? (req.body ?? {}) : req[part])
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}

export function notFoundHandler(_req, _res, next) {
  next(errors.notFound('Route not found.'))
}

export function errorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    let status = 500
    let body = { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' }
    if (err instanceof AppError) {
      status = err.status
      body = { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) }
    } else if (err instanceof ZodError) {
      const fields = {}
      for (const issue of err.issues) {
        const key = issue.code === 'unrecognized_keys' ? issue.keys.join(',') : issue.path.join('.') || 'request'
        fields[key] = issue.code === 'unrecognized_keys' ? 'Not allowed.' : issue.message
      }
      status = 400
      body = { code: 'VALIDATION_FAILED', message: 'Please correct the highlighted fields.', fields }
    } else if (err?.type === 'entity.parse.failed') {
      status = 400
      body = { code: 'VALIDATION_FAILED', message: 'The request body is not valid JSON.' }
    } else if (err?.type === 'entity.too.large') {
      status = 413
      body = { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' }
    }
    if (status >= 500) (req.log ?? logger).error({ err, requestId: req.id }, 'unhandled error')
    res.status(status).json({ error: { ...body, requestId: req.id } })
  }
}
