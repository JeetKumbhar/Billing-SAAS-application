import { z } from 'zod'
import { FEATURES, LIMIT_KEYS } from '../plans/plan.model.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const when = z.iso.datetime({ offset: true, message: 'Use a date and time such as 2027-03-31T18:29:59Z.' }).transform((s) => new Date(s))
const reason = z.string().trim().max(500)
const limitValue = z.number().int().min(0).max(1_000_000_000).nullable()

const limits = z.strictObject(Object.fromEntries(LIMIT_KEYS.map((k) => [k, limitValue.optional()])))
const features = z.strictObject(Object.fromEntries(FEATURES.map((k) => [k, z.boolean().optional()])))

export const planIdParams = z.strictObject({ id: objectId })

export const createPlanBody = z.strictObject({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/, 'Use 3–40 lowercase letters, digits, hyphens or underscores.'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  priceMinor: z.number().int().min(0).max(100_000_000),
  interval: z.enum(['MONTH', 'YEAR']),
  limits: limits.default({}),
  features: features.default({}),
})

export const updatePlanBody = z
  .strictObject({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    priceMinor: z.number().int().min(0).max(100_000_000).optional(),
    interval: z.enum(['MONTH', 'YEAR']).optional(),
    limits: limits.optional(),
    features: features.optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Nothing to change.', path: ['request'] })

export const listPlansQuery = z.strictObject({
  status: z.enum(['ACTIVE', 'RETIRED']).optional(),
  includeVersions: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
})

export const assignBody = z.strictObject({ planId: objectId, mode: z.enum(['TRIAL', 'ACTIVE']), expiresAt: when, reason: reason.optional() })
export const changeBody = z.strictObject({ planId: objectId, effective: z.enum(['NOW', 'NEXT_RENEWAL']).default('NEXT_RENEWAL'), reason: reason.optional() })
export const activateBody = z.strictObject({ expiresAt: when, reason: reason.optional() })
export const suspendBody = z.strictObject({ reason: reason.min(1, 'A reason is required.') })
export const expireBody = z.strictObject({ reason: reason.min(1, 'A reason is required.') })
export const extendBody = z
  .strictObject({ expiresAt: when.optional(), days: z.number().int().min(1).max(3660).optional(), reason: reason.optional() })
  .refine((o) => (o.expiresAt ? 1 : 0) + (o.days ? 1 : 0) === 1, { message: 'Give either expiresAt or days.', path: ['expiresAt'] })
export const noteBody = z.strictObject({
  note: z.string().trim().min(1, 'Write a note.').max(500),
  amountPaise: z.number().int().min(0).max(100_000_000_000).optional(),
  reference: z.string().trim().max(80).optional(),
})

export const listSubscriptionsQuery = z.strictObject({
  status: z.enum(['TRIAL', 'ACTIVE', 'EXPIRED', 'SUSPENDED']).optional(),
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})
export const businessIdParams = z.strictObject({ id: objectId })
