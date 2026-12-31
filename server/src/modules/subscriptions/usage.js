// Counts used for plan-limit checks and for the usage summary. Each later phase registers its own counter
// (products in Phase 22, bills in Phase 26, image storage in Phase 22) so limits are enforced from the database, not the UI.
export function createUsageService({ memberships }) {
  const providers = {
    maxStaff: (businessId) => memberships.countActiveStaff(businessId),
    maxProducts: async () => 0,
    maxBillsPerMonth: async () => 0,
    maxImageStorageMb: async () => 0,
  }
  return {
    register(key, fn) { providers[key] = fn },
    async forBusiness(businessId) {
      const out = {}
      for (const [key, fn] of Object.entries(providers)) out[key] = await fn(businessId)
      return out
    },
  }
}
