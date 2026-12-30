import { AuditLog } from './audit.model.js'

// Insert-only by design: this module exposes no update or delete.
export const auditRepository = {
  async record(entry) {
    await AuditLog.create(entry)
  },
}
