// Dates are local calendar days as 'YYYY-MM-DD'; they sort correctly as strings.
export function toISODate(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function daysBefore(date, days) {
  return toISODate(new Date(date.getFullYear(), date.getMonth(), date.getDate() - days))
}

export function formatDate(iso) {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
