import { z } from 'zod'
import { gstinError, normalizeGstin, STATES } from '../../lib/gst.js'
import { normalizeMobile } from '../../lib/phone.js'
import { cleanName } from '../catalogue/catalogue.queries.js'

const text = (max, label) => z.string().trim().min(1, `${label} is required.`).max(max, `${label} must be at most ${max} characters.`).transform(cleanName)
const mobile = z.string().trim().transform((s, ctx) => {
  const m = normalizeMobile(s)
  if (!m) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit mobile number.' })
  return m
})
const gstin = z.string().trim().transform((s, ctx) => {
  const v = normalizeGstin(s)
  const problem = gstinError(v)
  if (problem) ctx.addIssue({ code: 'custom', message: problem })
  return v
})
const stateCode = z.enum(STATES.map(([c]) => c), { error: 'Choose a valid state.' })
const longText = (max) => z.string().trim().max(max, `Must be at most ${max} characters.`).transform(cleanName)

export const idParams = z.strictObject({ id: z.string().max(64) })

const fields = {
  name: text(100, 'Customer name'),
  mobile,
  address: longText(300).nullable(),
  billingAddress: longText(300).nullable(),
  gstin: gstin.nullable(),
  stateCode: stateCode.nullable(),
  notes: z.string().trim().max(500).nullable(),
}
export const customerCreateBody = z.strictObject({
  name: fields.name, mobile: fields.mobile, address: fields.address.optional(), billingAddress: fields.billingAddress.optional(),
  gstin: fields.gstin.optional(), stateCode: fields.stateCode.optional(), notes: fields.notes.optional(),
})
export const customerPatchBody = z
  .strictObject({
    version: z.number().int().min(0),
    name: fields.name.optional(), mobile: fields.mobile.optional(), address: fields.address.optional(), billingAddress: fields.billingAddress.optional(),
    gstin: fields.gstin.optional(), stateCode: fields.stateCode.optional(), notes: fields.notes.optional(),
  })
  .refine((b) => Object.keys(b).some((k) => k !== 'version'), { message: 'Send at least one field to change.' })
export const customerStatusBody = z.strictObject({ version: z.number().int().min(0).optional() })
// A customer created on the spot while billing. The same rules as a normal customer.
export const customerDraft = customerCreateBody

export const customerListQuery = z.strictObject({
  search: z.string().trim().max(80).optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  stateCode: stateCode.optional(),
  hasGstin: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: z.enum(['name', 'recent']).default('name'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})
export const lookupQuery = z.strictObject({ q: z.string().trim().min(1, 'Type a name or mobile number.').max(80) })
const when = z.iso.datetime({ offset: true }).transform((v) => new Date(v))
export const statementQuery = z.strictObject({ from: when.optional(), to: when.optional(), page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) })
