// Login identifiers are an email address or a 10-digit Indian mobile number.
export function normalizeIdentifier(raw) {
  const text = String(raw ?? '').trim()
  if (text.includes('@')) {
    const email = text.toLowerCase()
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { type: 'email', value: email } : null
  }
  const digits = text.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? { type: 'mobile', value: digits } : null
}

export function maskIdentifier({ type, value }) {
  if (type === 'email') {
    const [name, domain] = value.split('@')
    return `${name[0]}***@${domain}`
  }
  return `******${value.slice(-4)}`
}

// Keeps enough of an address to spot patterns without storing the full IP.
// IPv4 keeps the first three parts; IPv6 keeps the first four 16-bit groups (the network prefix).
function expandIpv6(ip) {
  const [head, tail] = ip.split('::')
  const h = head ? head.split(':') : []
  const t = tail === undefined ? [] : tail ? tail.split(':') : []
  if (tail === undefined) return h.length === 8 ? h : null
  const fill = 8 - h.length - t.length
  return fill < 0 ? null : [...h, ...Array(fill).fill('0'), ...t]
}
export function truncateIp(ip) {
  if (!ip) return null
  const clean = ip.replace(/^::ffff:/i, '')
  if (clean.includes(':')) {
    const groups = expandIpv6(clean)
    if (!groups) return null
    const prefix = groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':')
    return `${prefix}::`
  }
  const parts = clean.split('.')
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0` : null
}
