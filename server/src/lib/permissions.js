// Staff permission flags. Owners implicitly hold all of them.
export const PERMISSIONS = [
  'products.manage',
  'tax.manage',
  'inventory.adjust',
  'customers.manage',
  'bills.create',
  'bills.editRate',
  'bills.void',
  'payments.record',
  'reports.view',
]

export const DEFAULT_STAFF_PERMISSIONS = Object.freeze(
  Object.fromEntries(PERMISSIONS.map((key) => [key, ['bills.create', 'customers.manage', 'payments.record'].includes(key)])),
)

export function hasPermission(ctx, key) {
  if (!ctx) return false
  if (ctx.role === 'OWNER') return true
  return ctx.role === 'STAFF' && ctx.permissions?.[key] === true
}

// Mongoose treats "products.manage" as a nested path, so permissions are stored as {products:{manage:true}}.
// This turns the stored shape back into the flat dotted keys the rest of the code uses.
export function flattenPermissions(value, prefix = '') {
  const out = {}
  for (const [key, v] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key
    if (v && typeof v === 'object') Object.assign(out, flattenPermissions(v, path))
    else out[path] = v === true
  }
  return out
}
