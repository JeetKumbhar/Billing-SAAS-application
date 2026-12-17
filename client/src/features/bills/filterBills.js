import { toISODate } from '../../lib/dates.js'
import { PERIODS } from '../dashboard/summary.js'

// bills come from selectBills(). Newest first.
export function filterBills(bills, { search = '', status = '', customerId = '', period = 'all' }, today = new Date()) {
  const term = search.trim().toLowerCase()
  const number = /^\+?[\d\s-]+$/.test(term) ? term.replace(/\D/g, '') : ''
  const from = PERIODS.find((option) => option.value === period).from(today)
  const to = toISODate(today)

  return bills
    .filter((b) => b.date >= from && b.date <= to)
    .filter((b) => !status || b.status === status)
    .filter((b) => !customerId || b.customerId === customerId)
    .filter(
      (b) =>
        !term ||
        b.number.toLowerCase().includes(term) ||
        b.customer?.name.toLowerCase().includes(term) ||
        (number.length >= 3 && b.customer?.mobile.replace(/\D/g, '').includes(number)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
}
