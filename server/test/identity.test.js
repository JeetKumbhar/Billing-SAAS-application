import { describe, expect, it } from 'vitest'
import { truncateIp } from '../src/lib/identity.js'

describe('truncateIp', () => {
  it('keeps the IPv4 /24', () => expect(truncateIp('203.0.113.77')).toBe('203.0.113.0'))
  it('unwraps IPv4-mapped IPv6', () => expect(truncateIp('::ffff:203.0.113.77')).toBe('203.0.113.0'))
  it('handles loopback', () => expect(truncateIp('::1')).toBe('0:0:0:0::'))
  it('keeps the IPv6 /64 prefix for full and compressed forms', () => {
    expect(truncateIp('2001:db8:85a3:1:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:85a3:1::')
    expect(truncateIp('2001:db8::1')).toBe('2001:db8:0:0::')
    expect(truncateIp('2001:0DB8:0000:0042::7')).toBe('2001:db8:0:42::')
  })
  it('returns null for empty or invalid input', () => {
    expect(truncateIp(null)).toBeNull()
    expect(truncateIp('not-an-ip')).toBeNull()
    expect(truncateIp('1:2:3:4:5:6:7:8:9')).toBeNull()
  })
})
