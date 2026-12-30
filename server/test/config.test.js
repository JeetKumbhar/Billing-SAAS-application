import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/config/env.js'
import { baseEnv } from './support/harness.js'

describe('configuration', () => {
  it('accepts a valid environment', () => {
    const c = loadConfig(baseEnv())
    expect(c.port).toBe(4000)
    expect(c.webOrigin).toBe('http://localhost:5173')
    expect(c.cloudinary).toBeNull()
  })
  it('fails when required values are missing, without printing secrets', () => {
    const env = baseEnv({ SESSION_SECRET: 'too-short-secret' })
    delete env.MONGODB_URI
    let message = ''
    try { loadConfig(env) } catch (e) { expect(e).toBeInstanceOf(ConfigError); message = e.message }
    expect(message).toContain('MONGODB_URI')
    expect(message).toContain('SESSION_SECRET')
    expect(message).not.toContain('too-short-secret')
  })
  it('requires all Cloudinary variables or none', () => {
    expect(() => loadConfig(baseEnv({ CLOUDINARY_CLOUD_NAME: 'abc' }))).toThrow(/Cloudinary/)
    const c = loadConfig(baseEnv({ CLOUDINARY_CLOUD_NAME: 'a', CLOUDINARY_API_KEY: 'b', CLOUDINARY_API_SECRET: 'c' }))
    expect(c.cloudinary.cloudName).toBe('a')
  })
  it('is strict in production', () => {
    expect(() => loadConfig(baseEnv({ NODE_ENV: 'production', WEB_ORIGIN: 'http://app.example.com' }))).toThrow(/https/)
    expect(() => loadConfig(baseEnv({ NODE_ENV: 'production', WEB_ORIGIN: 'https://app.example.com', SESSION_SECRET: 'replace-with-'.padEnd(40, 'x') }))).toThrow(/placeholder/)
    expect(loadConfig(baseEnv({ NODE_ENV: 'production', WEB_ORIGIN: 'https://app.example.com' })).isProduction).toBe(true)
  })
  it('treats blank optional values as unset', () => {
    expect(loadConfig(baseEnv({ COOKIE_DOMAIN: '', CLOUDINARY_CLOUD_NAME: '' })).cookieDomain).toBeUndefined()
  })
})
