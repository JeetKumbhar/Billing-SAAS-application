import { validateGstProfile } from '../gst/gst.js'

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
export const MAX_LOGO_BYTES = 200 * 1024

export function saveSettings(data, input) {
  const prefix = clean(input.invoicePrefix).toUpperCase()
  const errors = {}
  if (!clean(input.name)) errors.name = 'Enter the business name.'
  if (!/^[A-Z0-9]{2,6}$/.test(prefix)) errors.invoicePrefix = 'Use 2 to 6 letters or digits.'
  const pan = clean(input.pan).toUpperCase()
  const ifsc = clean(input.bankIfsc).toUpperCase()
  const account = clean(input.bankAccount).toUpperCase()
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) errors.pan = 'Enter a 10-character PAN, for example ABCDE1234F.'
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errors.bankIfsc = 'Enter an 11-character IFSC code.'
  if (account && !/^[A-Z0-9]{6,20}$/.test(account)) errors.bankAccount = 'Use 6 to 20 letters or digits.'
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
    proprietor: clean(input.proprietor),
    invocation: clean(input.invocation),
    invoiceTagline: clean(input.invoiceTagline),
    pan, bankName: clean(input.bankName), bankAccount: account, bankIfsc: ifsc,
    paymentTerms: clean(input.paymentTerms),
    lateInterestClause: clean(input.lateInterestClause),
    autoInvoiceDemo: Boolean(input.autoInvoiceDemo),
  }
  return { data: { ...data, business } }
}
