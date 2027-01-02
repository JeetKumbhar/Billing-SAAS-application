// Bill arithmetic. Everything is integers: money in paise, quantity in thousandths, GST rate in basis points (18% = 1800).
// Big numbers use BigInt for the multiplication, so a huge quantity times a huge rate can never silently lose precision.
//
// Rules (roundingRule LINE_HALF_UP_ODD_PAISA_TO_SGST_v1). These match the client demo and still need a qualified tax
// professional's sign-off before real use:
//   * Prices are tax-EXCLUSIVE: the applied rate is the taxable value and GST is added on top.
//   * taxable value of a line = quantity x applied rate, rounded half-up to the paisa.
//   * tax of a line           = taxable x that PRODUCT's GST rate, rounded half-up to the paisa. Never one rate for the whole bill.
//   * intra-state: CGST is half the line tax rounded down, SGST takes the rest (so an odd paisa goes to SGST). inter-state: all IGST.
//   * totals are sums of the rounded line figures (no invoice-level re-rounding).
export const ROUNDING_RULE = 'LINE_HALF_UP_ODD_PAISA_TO_SGST_v1'
export const MAX_RATE_PAISE = 100_000_000 // Rs 10 lakh per unit
export const MAX_QTY_MILLI = 1_000_000_000 // 1 million units
export const MAX_LINE_PAISE = 1_000_000_000_000 // Rs 10,000 crore

export const taxableOf = (appliedRatePaise, qtyMilli) => Number((BigInt(appliedRatePaise) * BigInt(qtyMilli) + 500n) / 1000n)
export const taxOf = (taxablePaise, rateBp) => Number((BigInt(taxablePaise) * BigInt(rateBp) + 5000n) / 10000n)

export function splitTax(taxPaise, supplyType) {
  if (supplyType === 'INTER') return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise }
  const cgstPaise = Math.floor(taxPaise / 2)
  return { cgstPaise, sgstPaise: taxPaise - cgstPaise, igstPaise: 0 }
}

// gstRateBp === null means "no tax on this line" (a Non-GST invoice). It is never treated as 0% or 18% by accident.
export function computeLine({ appliedRatePaise, qtyMilli, gstRateBp = null, supplyType = null }) {
  const taxablePaise = taxableOf(appliedRatePaise, qtyMilli)
  if (taxablePaise > MAX_LINE_PAISE) return { tooLarge: true }
  const taxPaise = gstRateBp === null ? 0 : taxOf(taxablePaise, gstRateBp)
  const split = gstRateBp === null ? { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 } : splitTax(taxPaise, supplyType)
  return { taxablePaise, taxPaise, ...split, lineTotalPaise: taxablePaise + taxPaise }
}

export function summarize(lines, { gst }) {
  const groups = new Map()
  let subtotalPaise = 0; let taxTotalPaise = 0
  for (const l of lines) {
    subtotalPaise += l.taxablePaise; taxTotalPaise += l.taxPaise
    if (!gst) continue
    const g = groups.get(l.gstRateBp) ?? { rateBp: l.gstRateBp, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0 }
    g.taxablePaise += l.taxablePaise; g.cgstPaise += l.cgstPaise; g.sgstPaise += l.sgstPaise; g.igstPaise += l.igstPaise; g.taxPaise += l.taxPaise
    groups.set(l.gstRateBp, g)
  }
  return { subtotalPaise, taxTotalPaise, totalPaise: subtotalPaise + taxTotalPaise, taxSummary: [...groups.values()].sort((a, b) => a.rateBp - b.rateBp) }
}

export const paymentStatusOf = (totalPaise, paidPaise) => (paidPaise >= totalPaise ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'UNPAID')
