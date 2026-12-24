import { validateGstProfile } from '../gst/gst.js'

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
export const MAX_LOGO_BYTES = 200 * 1024

export function saveSettings(data, input) {
  const prefix = clean(input.invoicePrefix).toUpperCase()
  const errors = {}
  if (!clean(input.name)) errors.name = 'Enter the business name.'
  if (!/^[A-Z0-9]{2,6}$/.test(prefix)) errors.invoicePrefix = 'Use 2 to 6 letters or digits.'
  const profile = validateGstProfile({ ...input.gst })
  if (profile.errors) errors.gst = profile.errors
  if (Object.keys(errors).length) return { errors }
  const business = {
    ...data.business,
    name: clean(input.name),
    address: clean(input.address),
    phone: clean(input.phone),
    notes: String(input.notes ?? '').trim(),
    invoicePrefix: prefix,
    logo: input.logo ?? null,
    gst: profile.gst,
    autoInvoiceDemo: Boolean(input.autoInvoiceDemo),
  }
  return { data: { ...data, business } }
}
