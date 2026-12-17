import { sumAmounts } from '../../lib/billing.js'
import { daysBefore, toISODate } from '../../lib/dates.js'
import { selectBills } from '../../data/selectors.js'

export const PERIODS = [
  { value: 'today', label: 'Today', from: (today) => toISODate(today) },
  { value: '7d', label: 'Last 7 days', from: (today) => daysBefore(today, 6) },
  { value: '30d', label: 'Last 30 days', from: (today) => daysBefore(today, 29) },
  { value: 'month', label: 'This month', from: (today) => `${toISODate(today).slice(0, 7)}-01` },
  { value: 'all', label: 'All time', from: () => '' },
]

// Sales and received follow the period. Outstanding is what is owed now, on all bills.
export function selectDashboard(data, period, today = new Date()) {
  const from = PERIODS.find((option) => option.value === period).from(today)
  const to = toISODate(today)
  const inPeriod = (row) => row.date >= from && row.date <= to
  const allBills = selectBills(data)
  const bills = allBills.filter(inPeriod)
  const owing = allBills.filter((bill) => bill.duePaise > 0)

  return {
    salesPaise: bills.reduce((sum, bill) => sum + bill.totalPaise, 0),
    billCount: bills.length,
    receivedPaise: sumAmounts(data.payments.filter(inPeriod)),
    outstandingPaise: owing.reduce((sum, bill) => sum + bill.duePaise, 0),
    customersWithDue: new Set(owing.map((bill) => bill.customerId)).size,
    customerCount: data.customers.length,
    recentBills: [...bills]
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
      .slice(0, 5),
  }
}
