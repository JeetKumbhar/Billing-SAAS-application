import { AuditLog } from './audit.model.js'

// Insert-only by design: this module exposes no update or delete.
export const auditRepository = {
  async record(entry, opts) {
    await AuditLog.create([entry], opts?.session ? { session: opts.session } : {})
  },
}
