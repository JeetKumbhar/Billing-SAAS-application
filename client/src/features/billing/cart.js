// Cart and bill-saving rules. Cart quantities are kept as typed text.
import { billTaxBreakup, billTotal, lineTax, lineTotal } from '../../lib/billing.js'
import { toISODate } from '../../lib/dates.js'
import { toPaise } from '../../lib/money.js'
import { buildGstSnapshot, gstEnabled, gstLineProblem, gstinError } from '../gst/gst.js'
import { queueInvoiceDocument } from '../messages/invoiceDelivery.js'
import { saveCustomer } from '../customers/customers.js'
import { applySale, stockShortages } from '../inventory/inventory.js'
import { sellableProducts } from './frequentlySold.js'

const WHOLE_UNITS = ['Bag', 'Pc']

// Each line starts at the product's saved selling rate and can be changed for this bill only.
// defaultRatePaise is the saved rate when the product was added. The Product record itself is never touched here.
export function addToCart(lines, product) {
  if (lines.some((line) => line.productId === product.id)) {
    return lines.map((line) => (line.productId === product.id ? { ...line, qty: String((Number(line.qty) || 0) + 1) } : line))
  }
  const { id: productId, name, unit, ratePaise, hsn = '', gstRate = null } = product
  return [...lines, { productId, name, unit, hsn, gstRate, challanNo: '', vehicleNo: '', size: '', defaultRatePaise: ratePaise, rate: rateText(ratePaise), qty: '1' }]
}

// The rate is kept as typed text, in rupees.
export const INVOICE_TYPES = ['GST', 'NON_GST']

// Business details frozen on the bill, so later Settings changes never alter an issued invoice. The logo is not copied.
const SELLER_FIELDS = ['name', 'proprietor', 'phone', 'address', 'invocation', 'invoiceTagline', 'pan', 'bankName', 'bankAccount', 'bankIfsc', 'paymentTerms', 'lateInterestClause', 'notes']
export const sellerSnapshot = (business) => Object.fromEntries(SELLER_FIELDS.map((key) => [key, business[key] ?? '']))

export const rateText = (paise) => String(paise / 100)

export function rateError({ rate }) {
  const text = String(rate).trim()
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) return 'Enter a rate above ₹0 (up to 2 decimals).'
  return null
}

// The rate this line will be billed at, in paise, or null while the text is not a valid rate.
export const appliedRate = (line) => (rateError(line) ? null : toPaise(String(line.rate).trim()))

export const isOverridden = (line) => {
  const applied = appliedRate(line)
  return applied !== null && applied !== line.defaultRatePaise
}

// Optional per-line details for the printed invoice: delivery challan number, vehicle number and size.
export const LINE_DETAIL_MAX = 30
export const setLineField = (lines, productId, key, value) => lines.map((line) => (line.productId === productId ? { ...line, [key]: value } : line))
export const lineDetailError = (line) => (['challanNo', 'vehicleNo', 'size'].some((key) => String(line[key] ?? '').trim().length > LINE_DETAIL_MAX) ? `Keep each detail under ${LINE_DETAIL_MAX} characters.` : null)

export const setLineRate = (lines, productId, rate) => lines.map((line) => (line.productId === productId ? { ...line, rate } : line))
export const resetLineRate = (lines, productId) => lines.map((line) => (line.productId === productId ? { ...line, rate: rateText(line.defaultRatePaise) } : line))

export function qtyError({ qty, unit }) {
  const text = String(qty).trim()
  if (!/^\d+(\.\d{1,3})?$/.test(text) || Number(text) <= 0) return 'Enter a quantity above 0.'
  if (WHOLE_UNITS.includes(unit) && !Number.isInteger(Number(text))) return `${unit} must be a whole number.`
  return null
}

// The saved bill item keeps the final applied rate and the default it started from.
// With GST invoicing on, each item also snapshots its HSN/SAC and GST rate (a missing rate bills at 0%).
export const cartItems = (lines, gstOn = false) => lines
  .filter((line) => !qtyError(line) && !rateError(line))
  .map(({ productId, name, unit, defaultRatePaise, qty, hsn, gstRate, challanNo, vehicleNo, size, ...line }) => ({
    productId, name, unit, qty: Number(qty), ratePaise: appliedRate(line), defaultRatePaise,
    // Challan, vehicle and size are optional and only stored when filled in.
    ...Object.fromEntries(Object.entries({ challanNo, vehicleNo, size }).map(([key, value]) => [key, String(value ?? '').trim()]).filter(([, value]) => value)),
    ...(gstOn ? { hsn: hsn ?? '', gstRate: gstRate ?? 0 } : {}),
  }))

export const cartTotal = (lines, gstOn = false) => billTotal(cartItems(lines, gstOn))

// Blank means nothing paid.
export function parsePaid(text) {
  const value = String(text).trim()
  if (!value) return 0
  return /^\d+(\.\d{1,2})?$/.test(value) ? toPaise(value) : null
}

export function nextBillNumber({ business, bills }) {
  const highest = bills.reduce((max, bill) => Math.max(max, Number(bill.number.split('-').pop()) || 0), 0)
  return `${business.invoicePrefix}-${String(highest + 1).padStart(4, '0')}`
}

// Saves the bill, its payment and any new customer together, or nothing at all.
// requestId identifies one bill draft, so submitting the same draft twice cannot deduct stock twice.
export function saveBill(data, { customer, lines, date, paid, method, requestId, placeOfSupply = '', invoiceType, transportName = '', paymentDueDate = '', challanNo = '', vehicleNo = '' }, today = new Date()) {
  const errors = {}
  const sellable = new Set(sellableProducts(data).map((p) => p.id))

  if (!customer) errors.customer = 'Select or create a customer.'
  if (!lines.length) errors.lines = 'Add at least one product.'
  else if (lines.some((line) => qtyError(line) || rateError(line) || lineDetailError(line))) errors.lines = 'Correct the highlighted quantities, rates and details.'
  else if (lines.some((line) => !sellable.has(line.productId))) errors.lines = 'Remove products that are no longer active.'
  if (requestId && data.bills.some((b) => b.requestId === requestId)) errors.lines = 'This bill was already saved.'
  if (!errors.lines) {
    const short = stockShortages(data, cartItems(lines))
    if (Object.keys(short).length) {
      errors.stock = short
      errors.lines = 'Reduce quantities to the available stock.'
    }
  }
  if (!date || date > toISODate(today)) errors.date = 'Choose today or an earlier date.'

  // The invoice type is chosen on the bill. Callers that do not pass one fall back to the business default.
  const type = invoiceType ?? (gstEnabled(data) ? 'GST' : 'NON_GST')
  if (!INVOICE_TYPES.includes(type)) errors.invoiceType = 'Choose GST Invoice or Non-GST Invoice.'
  const gstOn = type === 'GST'
  const transport = String(transportName).trim().replace(/\s+/g, ' ')
  if (transport.length > 60) errors.transportName = 'Keep the transport name under 60 characters.'
  const dueDate = String(paymentDueDate ?? '').trim()
  if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || (date && dueDate < date))) errors.paymentDueDate = 'Choose a due date on or after the bill date.'
  if (gstOn) {
    const missing = Object.fromEntries(lines.map((line) => [line.productId, gstLineProblem(line)]).filter(([, problem]) => problem))
    if (Object.keys(missing).length) {
      errors.gstRates = missing
      errors.lines = errors.lines ?? 'Some products have no GST rate. Set it on the Products page, or choose Non-GST Invoice.'
    }
  }
  const headerChallan = String(challanNo).trim()
  const headerVehicle = String(vehicleNo).trim()
  if (headerChallan.length > LINE_DETAIL_MAX || headerVehicle.length > LINE_DETAIL_MAX) errors.transportName = errors.transportName ?? `Keep challan and vehicle numbers under ${LINE_DETAIL_MAX} characters.`
  if (gstOn && gstinError(data.business.gst.gstin)) errors.lines = errors.lines ?? 'Complete the GST profile in Settings first.'
  const total = cartTotal(lines, gstOn)
  const paidPaise = parsePaid(paid)
  if (paidPaise === null) errors.paid = 'Enter an amount with up to 2 decimals.'
  else if (paidPaise > total) errors.paid = 'Amount paid cannot exceed the total.'
  if (Object.keys(errors).length) return { errors }

  let next = data
  let customerId = customer.id
  if (customer.draft) {
    const saved = saveCustomer(data, customer.draft)
    if (saved.errors) return { errors: { customer: saved.errors.mobile ?? saved.errors.name } }
    next = saved.data
    customerId = saved.id
  } else if (!data.customers.some((c) => c.id === customerId)) {
    return { errors: { customer: 'Select the customer again.' } }
  }

  const number = nextBillNumber(data)
  const billCustomer = next.customers.find((c) => c.id === customerId)
  const gstSnapshot = gstOn ? buildGstSnapshot(next, billCustomer, placeOfSupply) : null
  // On a GST bill every line also keeps its own taxable value and tax split, so the saved invoice never depends
  // on recalculating from today's rules.
  const items = cartItems(lines, gstOn).map((item) => {
    if (!gstOn) return item
    const split = billTaxBreakup([item], gstSnapshot.supply)
    return { ...item, taxablePaise: lineTotal(item), taxPaise: lineTax(item), cgstPaise: split.cgst, sgstPaise: split.sgst, igstPaise: split.igst, lineTotalPaise: lineTotal(item) + lineTax(item) }
  })
  const bill = {
    id: `bill-${number}`, number, date, customerId, invoiceType: type, items,
    ...(headerChallan ? { challanNo: headerChallan } : {}), ...(headerVehicle ? { vehicleNo: headerVehicle } : {}),
    ...(transport ? { transportName: transport } : {}), ...(dueDate ? { paymentDueDate: dueDate } : {}),
    seller: sellerSnapshot(data.business),
    ...(gstOn ? { gst: gstSnapshot } : {}),
    ...(requestId ? { requestId } : {}),
  }
  const payments = paidPaise > 0
    ? [...next.payments, { id: `pay-${number}`, billId: bill.id, amountPaise: paidPaise, date, method, reference: '' }]
    : next.payments
  // Bill, payment, customer and stock deduction are one change: it all happens, or none of it does.
  const sold = applySale({ ...next, bills: [...next.bills, bill], payments }, bill, new Date())
  // The simulated delivery event is added last and can never undo the bill or the stock deduction.
  return { data: queueInvoiceDocument(sold, bill), bill }
}
