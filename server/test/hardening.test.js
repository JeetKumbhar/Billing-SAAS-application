import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { createHarness, HDR } from './support/harness.js'

describe('hardening', () => {
  it('rate-limits repeated login attempts from one address', async () => {
    const h = await createHarness()
    let last
    for (let i = 0; i < 21; i++) last = await h.request().post('/api/v1/auth/login').set(HDR).send({ identifier: 'a@b.co', password: 'x' })
    expect(last.status).toBe(429)
    expect(last.body.error.code).toBe('RATE_LIMITED')
  })

  it('refuses to start with a bad configuration and does not print the secret', () => {
    const run = spawnSync(process.execPath, ['src/server.js'], {
      env: { PATH: process.env.PATH, SESSION_SECRET: 'tiny-secret-value', MONGODB_URI: 'mongodb://127.0.0.1:1/x', WEB_ORIGIN: 'http://localhost:5173' },
      encoding: 'utf8',
      timeout: 15000,
    })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('SESSION_SECRET')
    expect(run.stderr + run.stdout).not.toContain('tiny-secret-value')
  }, 30_000) // starts a real node process; on a busy Windows machine with all test files running it can exceed the 5 s default
})

describe('stored shapes', async () => {
  const { flattenPermissions, hasPermission, DEFAULT_STAFF_PERMISSIONS } = await import('../src/lib/permissions.js')
  const { Membership } = await import('../src/modules/memberships/membership.model.js')
  const { User } = await import('../src/modules/users/user.model.js')

  it('flattens the nested Mongoose permission shape back to dotted keys', () => {
    const m = new Membership({ userId: 'a'.repeat(24), businessId: 'b'.repeat(24), role: 'STAFF' })
    const flat = flattenPermissions(m.toObject().permissions)
    expect(flat).toEqual(DEFAULT_STAFF_PERMISSIONS)
    expect(hasPermission({ role: 'STAFF', permissions: flat }, 'bills.create')).toBe(true)
    expect(hasPermission({ role: 'STAFF', permissions: flat }, 'products.manage')).toBe(false)
  })

  it('requires an email or mobile, and an email for admins', async () => {
    const none = await new User({ name: 'x', passwordHash: 'h' }).validate().catch((e) => e)
    expect(none.errors.email).toBeDefined()
    const admin = await new User({ name: 'x', mobile: '9876543210', passwordHash: 'h', platformRole: 'ADMIN' }).validate().catch((e) => e)
    expect(admin.errors.email).toBeDefined()
    expect(await new User({ name: 'x', email: 'A@B.co', passwordHash: 'h' }).validate()).toBeUndefined()
  })
})
