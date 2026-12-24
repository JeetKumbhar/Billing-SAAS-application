// Simulated automatic invoice-document delivery. Nothing here contacts WhatsApp or any other service, and no
// PDF file is created: the event only records the document name that would be attached. The only state is
// "Demo queued": there is no Sent, Delivered or Read state for a simulated event.
import { normalizeMobile } from '../customers/customers.js'

export const INVOICE_QUEUED = 'Demo queued'

export const invoiceDocumentName = (billNumber, invoiceType) => `${invoiceType === 'GST' ? 'Tax-Invoice' : 'Invoice'}-${billNumber}.pdf`

export const autoInvoiceEnabled = (data) => Boolean(data.business.autoInvoiceDemo)

// Adds a queue event for a just-saved bill. Returns the data unchanged when the setting is off or the customer
// has no usable mobile number. A failure while building the event is swallowed, so the bill and the stock
// deduction it belongs to are never undone.
export function queueInvoiceDocument(data, bill, now = new Date()) {
  try {
    if (!autoInvoiceEnabled(data)) return data
    const customer = data.customers.find((c) => c.id === bill.customerId)
    const mobile = customer && normalizeMobile(customer.mobile)
    if (!mobile) return data
    const events = data.messageEvents ?? []
    const event = {
      id: `msg-${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      type: 'Invoice document', customerId: customer.id, billId: bill.id, billNumber: bill.number, mobile,
      invoiceType: bill.invoiceType ?? 'NON_GST', documentName: invoiceDocumentName(bill.number, bill.invoiceType), state: INVOICE_QUEUED, createdAt: now.toISOString(),
    }
    return { ...data, messageEvents: [...events, event] }
  } catch {
    return data
  }
}

export const eventsForBill = (data, billId) => (data.messageEvents ?? []).filter((e) => e.billId === billId)
