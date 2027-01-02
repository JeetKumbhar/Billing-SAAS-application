// Small adapters that let earlier modules use bill data without importing the bills module themselves.

// Catalogue: a product that is on any bill can never be deleted (deactivate it instead).
export const billProductGuard = (bills) => async (businessId, productId) =>
  (await bills.existsWithProduct(businessId, productId)) ? 'This product is on saved bills and cannot be deleted. Deactivate it instead.' : null

// Catalogue "Frequently Sold": distinct final bills per product in the window, this business only.
export const createSalesHistory = (bills) => ({ productBillCounts: (businessId, opts) => bills.productBillCounts(businessId, opts) })

// Customers: totals across this customer's final bills. The statement (bills, payments, running balance) arrives with Phase 26.
export const createCustomerHistory = (bills) => ({
  async summary(businessId, customerId) {
    const t = await bills.customerTotals(businessId, customerId)
    return { billCount: t.billCount, totalBilledPaise: t.totalBilledPaise, paidPaise: t.paidPaise, outstandingPaise: t.totalBilledPaise - t.paidPaise, source: 'BILLS' }
  },
})
