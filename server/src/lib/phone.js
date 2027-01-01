// Indian mobile numbers are stored as the bare 10 digits (starting 6-9). Accepts "+91 98765 43210", "098765-43210", etc.
// Returns null when the text is not a valid number, so callers can decide how to report it.
export function normalizeMobile(raw) {
  const text = String(raw ?? '').trim()
  if (!/^\+?[\d\s-]+$/.test(text)) return null
  const digits = text.replace(/[\s+-]/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}
export const formatMobile = (mobile) => (mobile ? `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}` : null)
