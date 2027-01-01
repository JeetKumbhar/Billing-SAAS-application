import { z } from 'zod'
import { cleanName } from './catalogue.queries.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const text = (max, label = 'This field') => z.string().trim().min(1, `${label} is required.`).max(max, `${label} must be at most ${max} characters.`).transform(cleanName)

export const idParams = z.strictObject({ id: z.string().max(64) })
export const categoryBody = z.strictObject({ name: text(60, 'Category name') })
export const categoryDeleteQuery = z.strictObject({ reassignTo: objectId.optional() })
export const categoryListQuery = z.strictObject({ active: z.enum(['true', 'false']).transform((v) => v === 'true').optional() })

const hsn = z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})$/, 'HSN/SAC must be 4, 6 or 8 digits.').nullable()
const gstRateBp = z.number().int('GST rate must be a whole number of basis points (18% = 1800).').min(0).max(10000).nullable()
const fields = {
  name: text(120, 'Product name'),
  categoryId: objectId,
  unit: text(20, 'Unit'),
  sellingRatePaise: z.number().int('Rate must be in whole paise.').min(0).max(1_000_000_000),
  description: z.string().trim().max(500).nullable(),
  hsn,
  gstRateBp,
}

export const productCreateBody = z.strictObject({
  name: fields.name, categoryId: fields.categoryId, unit: fields.unit, sellingRatePaise: fields.sellingRatePaise,
  description: fields.description.optional(), hsn: hsn.optional(), gstRateBp: gstRateBp.optional(), active: z.boolean().optional(),
})

export const productPatchBody = z
  .strictObject({
    version: z.number().int().min(0),
    name: fields.name.optional(), categoryId: fields.categoryId.optional(), unit: fields.unit.optional(),
    sellingRatePaise: fields.sellingRatePaise.optional(), description: fields.description.optional(), hsn: hsn.optional(), gstRateBp: gstRateBp.optional(),
  })
  .refine((b) => Object.keys(b).some((k) => k !== 'version'), { message: 'Send at least one field to change.' })

export const productStatusBody = z.strictObject({ version: z.number().int().min(0).optional() })

export const productListQuery = z.strictObject({
  search: z.string().trim().max(80).optional(),
  categoryId: objectId.optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export const imageConfirmBody = z.strictObject({ publicId: z.string().trim().min(10).max(200), alt: z.string().trim().max(120).nullable().optional() })
