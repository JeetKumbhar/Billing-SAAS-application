import { z } from 'zod'
import { MOVEMENT_TYPES } from './inventory.queries.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const MAX = 1_000_000_000_000 // 1 billion units, in thousandths
const text = (max, label) => z.string().trim().min(1).max(max, `${label} must be at most ${max} characters.`)

export const productIdParams = z.strictObject({ id: z.string().max(64) })

export const openingBody = z.strictObject({ productId: objectId, qtyMilli: z.number().int('Quantity must be a whole number of thousandths (2.5 units = 2500).').min(1).max(MAX), note: text(300, 'Note').optional() })
export const stockInBody = openingBody
export const adjustBody = z.strictObject({
  productId: objectId,
  deltaMilli: z.number().int('Change must be a whole number of thousandths.').min(-MAX).max(MAX).refine((n) => n !== 0, 'The change cannot be zero.'),
  reason: z.string().trim().min(3, 'Please give a reason (at least 3 characters).').max(200, 'Reason must be at most 200 characters.'),
  note: text(300, 'Note').optional(),
})
export const lowStockBody = z.strictObject({ lowStockMilli: z.number().int().min(0).max(MAX) })

export const idempotencyKey = z.string().trim().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Idempotency-Key must be 8 to 64 letters, digits, "-" or "_" (a UUID is ideal).')

const when = z.iso.datetime({ offset: true }).transform((v) => new Date(v))
export const movementListQuery = z.strictObject({
  productId: objectId.optional(),
  type: z.enum(MOVEMENT_TYPES).optional(),
  from: when.optional(),
  to: when.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})
export const historyQuery = movementListQuery.omit({ productId: true })

export const inventorySettingsBody = z
  .strictObject({ enabled: z.boolean().optional(), allowNegativeStock: z.boolean().optional(), lowStockDefaultMilli: z.number().int().min(0).max(MAX).optional() })
  .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one setting to change.' })
