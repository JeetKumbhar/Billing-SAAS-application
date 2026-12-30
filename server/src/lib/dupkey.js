// MongoDB reports a unique-index violation as error code 11000. Returns the offending field name or null.
export function duplicateKeyField(err) {
  if (err?.code !== 11000) return null
  const key = Object.keys(err.keyPattern ?? err.keyValue ?? {})[0]
  return key ?? 'value'
}
