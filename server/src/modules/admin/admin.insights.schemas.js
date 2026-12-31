import { z } from 'zod'

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.')
const when = z.iso.datetime({ offset: true, message: 'Use a date and time such as 2027-03-31T18:29:59Z.' }).transform((s) => new Date(s))
const paging = { page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }

export const auditQuery = z
  .strictObject({
    ...paging,
    businessId: objectId.optional(),
    actorUserId: objectId.optional(),
    action: z.string().trim().toLowerCase().regex(/^[a-z_]+(\.[a-z_]*)?$/, 'Use an action such as business.status or a family such as business.').max(60).optional(),
    outcome: z.enum(['SUCCESS', 'DENIED', 'FAILED']).optional(),
    from: when.optional(),
    to: when.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '"from" must not be after "to".', path: ['from'] })

export const businessAuditQuery = z.strictObject({
  ...paging,
  actorUserId: objectId.optional(),
  action: auditQuery.shape.action,
  outcome: auditQuery.shape.outcome,
  from: when.optional(),
  to: when.optional(),
})

export const usageListQuery = z.strictObject({ ...paging, pageSize: z.coerce.number().int().min(1).max(50).default(25), status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(), search: z.string().trim().max(80).optional() })
