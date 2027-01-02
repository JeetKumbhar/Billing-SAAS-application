import { z } from 'zod'
import { STATES } from '../../lib/gst.js'
import { isYmd } from '../../lib/time.js'
import { MAX_QTY_MILLI, MAX_RATE_PAISE } from '../../lib/tax.js'
import { customerDraft } from '../customers/customer.schemas.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const ymd = z.string().trim().refine(isYmd, 'Use a date like 2027-01-31.').refine((s) => s >= '2000-01-01', 'Choose a date after 1 January 2000.')
const short = (max, label) => z.string().trim().max(max, `${label} must be at most ${max} characters.`).transform((s) => s.replace(/\s+/g, ' '))
const stateCode = z.enum(STATES.map(([c]) => c), { error: 'Choose a valid state.' })

export const idParams = z.strictObject({ id: z.string().max(64) })

// Only what the person chooses. Totals, taxes, names, units, HSN, GST rates and snapshots are NEVER accepted from the client:
// any of those fields is rejected as unknown, and the server works every figure out itself.
const itemBody = z.strictObject({
  productId: objectId,
  qtyMilli: z.number({ error: 'Enter a quantity.' }).int('Quantity must be a whole number of thousandths (2.5 units = 2500).').min(1, 'Enter a quantity above 0.').max(MAX_QTY_MILLI, 'That quantity is too large.'),
  appliedRatePaise: z.number().int('Rate must be in whole paise.').min(1, 'Enter a rate above 0.').max(MAX_RATE_PAISE, 'That rate is too large.').optional(),
  size: short(30, 'Size').optional(),
  challanNo: short(30, 'Challan number').optional(),
  vehicleNo: short(30, 'Vehicle number').optional(),
})

export const createBillBody = z
  .strictObject({
    invoiceType: z.enum(['GST', 'NON_GST'], { error: 'Choose GST Invoice or Non-GST Invoice.' }),
    date: ymd.optional(),
    customerId: objectId.optional(),
    newCustomer: customerDraft.optional(),
    placeOfSupplyStateCode: stateCode.optional(),
    transportName: short(60, 'Transport name').optional(),
    challanNo: short(30, 'Challan number').optional(),
    vehicleNo: short(30, 'Vehicle number').optional(),
    paymentDueDate: ymd.optional(),
    items: z.array(itemBody).min(1, 'Add at least one product.').max(100, 'A bill can have at most 100 lines.'),
  })
  .refine((b) => Boolean(b.customerId) !== Boolean(b.newCustomer), { message: 'Choose an existing customer or enter a new one.', path: ['customerId'] })

export const voidBody = z.strictObject({ reason: z.string().trim().min(3, 'Please give a reason (at least 3 characters).').max(200, 'Reason must be at most 200 characters.') })

export const billListQuery = z
  .strictObject({
    search: z.string().trim().max(80).optional(),
    status: z.enum(['FINAL', 'VOID']).optional(),
    paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(),
    invoiceType: z.enum(['GST', 'NON_GST']).optional(),
    customerId: objectId.optional(),
    from: ymd.optional(),
    to: ymd.optional(),
    sort: z.enum(['newest', 'oldest']).default('newest'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'The start date must be on or before the end date.', path: ['from'] })

export const idempotencyKey = z.string().trim().regex(/^[A-Za-z0-9_-]{8,64}$/)
