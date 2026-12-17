export const STATUS = { PAID: 'Paid', PARTIAL: 'Partially Paid', DUE: 'Due' }

export const lineTotal = (item) => Math.round(item.ratePaise * item.qty)

export const billTotal = (items) => items.reduce((sum, item) => sum + lineTotal(item), 0)

export const sumAmounts = (payments) => payments.reduce((sum, payment) => sum + payment.amountPaise, 0)

export function paymentStatus(totalPaise, paidPaise) {
  if (paidPaise >= totalPaise) return STATUS.PAID
  return paidPaise > 0 ? STATUS.PARTIAL : STATUS.DUE
}
