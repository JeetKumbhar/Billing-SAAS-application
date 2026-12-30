// In-memory implementations of the repository interfaces, used by the HTTP tests.
// test/repositories.contract.test.js runs the same checks against the MongoDB repositories.
let counter = 0
export const newId = () => (++counter).toString(16).padStart(24, '0')
const clone = (o) => (o ? structuredClone(o) : null)

export function createMemoryRepos() {
  const state = { users: [], memberships: [], businesses: [], audit: [] }

  const users = {
    async findById(id) { return clone(state.users.find((u) => u.id === String(id))) },
    async findByIdentifier({ type, value }) { return clone(state.users.find((u) => u[type] === value)) },
    async create(data) {
      const user = { platformRole: 'NONE', status: 'ACTIVE', sessionVersion: 0, failedLogins: 0, lockedUntil: null, lastLoginAt: null, mustChangePassword: false, ...data, id: newId() }
      state.users.push(user)
      return clone(user)
    },
    async registerFailedLogin(id, { now, max, lockMs }) {
      const u = state.users.find((x) => x.id === id)
      u.failedLogins += 1
      if (u.failedLogins >= max) { u.failedLogins = 0; u.lockedUntil = new Date(now + lockMs) }
      return clone(u)
    },
    async markLoginSuccess(id, now) {
      const u = state.users.find((x) => x.id === id)
      Object.assign(u, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(now) })
      return clone(u)
    },
    async setPassword(id, passwordHash) {
      const u = state.users.find((x) => x.id === id)
      Object.assign(u, { passwordHash, mustChangePassword: false, sessionVersion: u.sessionVersion + 1 })
      return clone(u)
    },
  }
  const memberships = {
    async findActiveByUser(userId) { return clone(state.memberships.filter((m) => m.userId === userId && m.status === 'ACTIVE')) },
    async findById(id) { return clone(state.memberships.find((m) => m.id === String(id))) },
  }
  const businesses = {
    async findById(id) { return clone(state.businesses.find((b) => b.id === String(id))) },
    async findManyByIds(ids) { return clone(state.businesses.filter((b) => ids.includes(b.id))) },
  }
  const audit = { async record(entry) { state.audit.push(entry) } }

  return { state, users, memberships, businesses, audit }
}
