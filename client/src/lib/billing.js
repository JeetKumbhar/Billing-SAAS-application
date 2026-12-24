export const STATUS = { PAID: 'Paid', PARTIAL: 'Partially Paid', DUE: 'Due' }

export const lineTotal = (item) => Math.round(item.ratePaise * item.qty)

// GST is added on top of the line amount (tax-exclusive pricing) and only for items that carry a gstRate.
export const lineTax = (item) => (item.gstRate ? Math.round((lineTotal(item) * item.gstRate) / 100) : 0)

export const billTotal = (items) => items.reduce((sum, item) => sum + lineTotal(item) + lineTax(item), 0)

// Taxable value and tax split, overall and per GST rate. supply is 'intra' (CGST + SGST) or 'inter' (IGST).
export function billTaxBreakup(items, supply = 'intra') {
  const rows = new Map()
  const out = { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0, byRate: [] }
  for (const item of items) {
    const taxable = lineTotal(item)
    const tax = lineTax(item)
    const cgst = supply === 'intra' ? Math.floor(tax / 2) : 0
    const sgst = supply === 'intra' ? tax - cgst : 0
    const igst = supply === 'inter' ? tax : 0
    const rate = item.gstRate ?? 0
    const row = rows.get(rate) ?? { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 }
    row.taxable += taxable; row.cgst += cgst; row.sgst += sgst; row.igst += igst
    rows.set(rate, row)
    out.taxable += taxable; out.cgst += cgst; out.sgst += sgst; out.igst += igst; out.tax += tax
  }
  out.byRate = [...rows.values()].sort((a, b) => a.rate - b.rate)
  return out
}

export const sumAmounts = (payments) => payments.reduce((sum, payment) => sum + payment.amountPaise, 0)

export function paymentStatus(totalPaise, paidPaise) {
  if (paidPaise >= totalPaise) return STATUS.PAID
  return paidPaise > 0 ? STATUS.PARTIAL : STATUS.DUE
}
