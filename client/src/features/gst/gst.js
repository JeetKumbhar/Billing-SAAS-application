// Demo GST rules. Every figure here is a labelled demo calculation: no GSTN validation, e-invoicing or
// e-way bill. Pricing is tax-exclusive (the bill rate is the taxable value and GST is added on top), tax is
// rounded to the nearest paisa per line, and CGST takes the rounded half with SGST taking the remaining paisa.
// The pricing and rounding rules need CA review before any real use.
import { selectBills } from '../../data/selectors.js'

export const STATES = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'],
  ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'],
  ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'],
  ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'], ['36', 'Telangana'],
  ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
]
// Convenient suggestions only. They never decide a product's rate: the owner enters and verifies it.
export const GST_RATE_SUGGESTIONS = [0, 0.25, 3, 5, 12, 18, 28]

// A rate is any number from 0 to 100 with up to 2 decimals.
export function gstRateError(text) {
  const value = String(text ?? '').trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) > 100) return 'Enter a GST rate from 0 to 100 (up to 2 decimals).'
  return null
}

// Why a bill line cannot be on a GST invoice, or null when it can. A missing rate is never treated as 0% or 18%.
export const gstLineProblem = (line) => (line.gstRate == null ? `GST rate not set for ${line.name}. Set it on the Products page, or choose Non-GST Invoice.` : null)

export const stateName = (code) => STATES.find(([c]) => c === code)?.[1] ?? ''
const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

// Format check only (15 characters, valid state code). It does not confirm the number exists.
export function gstinError(text) {
  const value = clean(text).toUpperCase()
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return 'Enter a 15-character GSTIN in the standard format.'
  if (!stateName(value.slice(0, 2))) return 'The first two digits are not a valid state code.'
  return null
}
export const normalizeGstin = (text) => clean(text).toUpperCase()

export const hsnError = (text) => (/^\d{4}(\d{2}|\d{4})?$/.test(clean(text)) ? null : 'Use a 4, 6 or 8 digit HSN/SAC code.')

export const gstEnabled = (data) => Boolean(data.business.gst?.enabled)

// Validates the Business Settings GST section. Returns { errors } or { gst }.
export function validateGstProfile(input) {
  const errors = {}
  const gstin = normalizeGstin(input.gstin)
  if (input.enabled || gstin) {
    const problem = gstinError(gstin)
    if (problem) errors.gstin = problem
    else if (input.stateCode && gstin.slice(0, 2) !== input.stateCode) errors.stateCode = 'The state must match the first two digits of the GSTIN.'
  }
  if (input.enabled) {
    if (!clean(input.legalName)) errors.legalName = 'Enter the registered business name.'
    if (!clean(input.address)) errors.address = 'Enter the registered address.'
    if (!stateName(input.stateCode)) errors.stateCode = errors.stateCode ?? 'Choose the state.'
  }
  if (Object.keys(errors).length) return { errors }
  return { gst: { enabled: Boolean(input.enabled), gstin, legalName: clean(input.legalName), address: clean(input.address), stateCode: input.stateCode ?? '' } }
}

// Intra-state supply charges CGST and SGST; inter-state supply charges IGST.
export const supplyType = (businessStateCode, placeOfSupplyCode) => (businessStateCode === placeOfSupplyCode ? 'intra' : 'inter')

// A frozen copy of the tax context, stored on the bill so later changes to settings or customers never alter it.
export function buildGstSnapshot(data, customer, placeOfSupplyCode = '') {
  const { gst } = data.business
  const code = placeOfSupplyCode || customer?.stateCode || gst.stateCode
  return {
    supply: supplyType(gst.stateCode, code),
    placeOfSupplyCode: code,
    placeOfSupplyState: stateName(code),
    businessGstin: gst.gstin,
    businessLegalName: gst.legalName,
    businessAddress: gst.address,
    businessState: stateName(gst.stateCode),
    customerGstin: customer?.gstin ?? '',
    customerBillingAddress: customer?.billingAddress || customer?.address || '',
  }
}

// Same tax data for any item list, used by the cart, preview and invoice so the figures cannot disagree.
export { billTaxBreakup } from '../../lib/billing.js'

// A sample GST invoice for Settings, built from the latest bill and the saved GST profile. Never stored.
export function gstPreviewBill(data) {
  const source = data.bills.at(-1)
  if (!source || gstinError(data.business.gst?.gstin)) return null
  const customer = data.customers.find((c) => c.id === source.customerId)
  const items = source.items.map((item) => {
    const product = data.products.find((p) => p.id === item.productId)
    return { ...item, hsn: product?.hsn ?? '', gstRate: product?.gstRate ?? 0 }
  })
  const bill = { ...source, id: 'preview', invoiceType: 'GST', number: `${data.business.invoicePrefix}-PREVIEW`, items, gst: buildGstSnapshot(data, customer) }
  return selectBills({ bills: [bill], payments: [], customers: data.customers })[0]
}
