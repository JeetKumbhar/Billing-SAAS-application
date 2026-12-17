// Every screen derives totals from here, so figures cannot disagree.
import { billTotal, paymentStatus, sumAmounts } from '../lib/billing.js'

export function selectBills({ bills, payments, customers }) {
  return bills.map((bill) => {
    const totalPaise = billTotal(bill.items)
    const paidPaise = sumAmounts(payments.filter((payment) => payment.billId === bill.id))
    return {
      ...bill,
      customer: customers.find((customer) => customer.id === bill.customerId),
      totalPaise,
      paidPaise,
      duePaise: totalPaise - paidPaise,
      status: paymentStatus(totalPaise, paidPaise),
    }
  })
}

export function selectCustomerSummaries(data) {
  const bills = selectBills(data)
  return data.customers.map((customer) => {
    const own = bills.filter((bill) => bill.customerId === customer.id)
    const sum = (key) => own.reduce((total, bill) => total + bill[key], 0)
    const totalPaise = sum('totalPaise')
    const paidPaise = sum('paidPaise')
    return {
      ...customer,
      billCount: own.length,
      totalPaise,
      paidPaise,
      duePaise: totalPaise - paidPaise,
      status: paymentStatus(totalPaise, paidPaise),
    }
  })
}
