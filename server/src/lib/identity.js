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
export function truncateIp(ip) {
  if (!ip) return null
  if (ip.includes(':')) return ip.replace(/^::ffff:/, '').split(':').slice(0, 4).join(':') + '::'
  const parts = ip.split('.')
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0` : null
}
