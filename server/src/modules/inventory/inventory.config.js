// What the signed-in business may do with stock, worked out on every request from the business record and its plan.
//   enabled           the owner's switch (off by default)
//   planAllows        the subscription plan includes the `inventory` feature
//   active            both of the above. Only then are stock levels tracked, shown and enforced.
// A business that is not active keeps billing exactly as before, without any stock fields.
export function inventoryContext(business, subscription) {
  const cfg = business?.inventory ?? {}
  const enabled = cfg.enabled === true
  const planAllows = subscription?.features?.inventory === true
  return {
    enabled,
    planAllows,
    active: enabled && planAllows,
    allowNegativeStock: cfg.allowNegativeStock === true,
    lowStockDefaultMilli: Number.isInteger(cfg.lowStockDefaultMilli) && cfg.lowStockDefaultMilli > 0 ? cfg.lowStockDefaultMilli : 0,
  }
}
