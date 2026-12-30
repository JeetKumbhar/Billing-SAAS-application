import { z } from 'zod'
import { SLUG_PATTERN } from '../../lib/slug.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const text = (max, label = 'This field') => z.string().trim().min(1, `${label} cannot be empty.`).max(max, `${label} is too long.`)
const mobile = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .refine((s) => /^[6-9]\d{9}$/.test(s), 'Enter a valid 10-digit mobile number.')
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(254))
const timezone = z.string().refine((tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
}, 'Unknown time zone.')

const contact = z.strictObject({ mobile: mobile.nullable().optional(), email: email.nullable().optional() })
const address = z.strictObject({
  line1: text(120).optional(), line2: text(120).optional(), city: text(80).optional(), district: text(80).optional(), state: text(60).optional(),
  stateCode: z.string().regex(/^\d{2}$/, 'State code is two digits.').optional(),
  pincode: z.string().regex(/^\d{6}$/, 'PIN code is six digits.').optional(),
})

export const idParams = z.strictObject({ id: objectId })

export const ownerInput = z.union([
  z.strictObject({ userId: objectId }),
  z.strictObject({ name: text(100, 'Name'), email: email.optional(), mobile: mobile.optional() }).refine((o) => o.email || o.mobile, { message: 'An email or mobile number is required.', path: ['email'] }),
])

export const createBusinessBody = z.strictObject({
  business: z.strictObject({
    name: text(120, 'Business name'),
    slug: z.string().trim().toLowerCase().regex(SLUG_PATTERN, 'Use 3–50 lowercase letters, digits and hyphens.').optional(),
    legalName: text(160).optional(),
    contact: contact.optional(),
    address: address.optional(),
    timezone: timezone.optional(),
    adminNotes: z.string().max(1000).optional(),
  }),
  owner: ownerInput,
  status: z.enum(['PENDING', 'ACTIVE']).default('PENDING'),
})

export const updateBusinessBody = z
  .strictObject({
    name: text(120, 'Business name').optional(),
    legalName: text(160).nullable().optional(),
    contact: contact.optional(),
    address: address.optional(),
    timezone: timezone.optional(),
    adminNotes: z.string().max(1000).nullable().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Nothing to change.', path: ['request'] })

const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  order: z.enum(['asc', 'desc']).default('desc'),
  search: z.string().trim().max(100).optional(),
}

export const listBusinessesQuery = z.strictObject({
  ...pagination,
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
  sort: z.enum(['name', 'createdAt', 'status']).default('createdAt'),
})

export const listOwnersQuery = z.strictObject({
  ...pagination,
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  sort: z.enum(['name', 'createdAt']).default('createdAt'),
})

export const businessStatusBody = z.strictObject({
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(500).optional(),
})

export const archiveBody = z.strictObject({
  reason: text(500, 'A reason'),
  confirmName: z.string().trim().min(1, 'Type the business name to confirm.').max(120),
})

export const updateOwnerBody = z
  .strictObject({ name: text(100, 'Name').optional(), email: email.nullable().optional(), mobile: mobile.nullable().optional() })
  .refine((o) => Object.keys(o).length > 0, { message: 'Nothing to change.', path: ['request'] })

export const ownerStatusBody = z.strictObject({ status: z.enum(['ACTIVE', 'DISABLED']), reason: z.string().trim().max(500).optional() })

export const transferBody = z.strictObject({
  // The owner the Admin was looking at. If ownership changed meanwhile the request is refused instead of applied twice.
  currentOwnerUserId: objectId,
  newOwner: ownerInput,
  reason: text(500, 'A reason'),
  confirmBusinessName: z.string().trim().min(1, 'Type the business name to confirm.').max(120),
  previousOwnerAction: z.enum(['REMOVE', 'KEEP_AS_STAFF']).default('REMOVE'),
})

export const createOwnerBody = z.strictObject({ owner: ownerInput })
