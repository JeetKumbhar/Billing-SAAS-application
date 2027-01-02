// All stored times are UTC instants. These helpers only describe them in a business's display time zone.
export function localDate(instant, timeZone) {
  // en-CA gives YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant))
}

const dayNumber = (ymd) => Math.floor(Date.UTC(...ymd.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) / 86_400_000)

// Whole calendar days from `now` to `expiresAt` as seen in the business time zone (0 on the expiry day or after).
export function calendarDaysLeft(expiresAt, now, timeZone) {
  return Math.max(0, dayNumber(localDate(expiresAt, timeZone)) - dayNumber(localDate(now, timeZone)))
}

export const DAY_MS = 86_400_000

export const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

// The UTC instant at which calendar day `ymd` begins in `timeZone`.
export function startOfLocalDay(ymd, timeZone) {
  const guess = Date.parse(`${ymd}T00:00:00Z`)
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(guess))
  const get = (t) => Number(parts.find((p) => p.type === t).value)
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  const candidate = guess - (shown - guess)
  // Re-check once so a zone whose offset changes between the guess and the answer (daylight saving) still lands on local midnight.
  const again = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(candidate))
  const g2 = (t) => Number(again.find((p) => p.type === t).value)
  return candidate - (Date.UTC(g2('year'), g2('month') - 1, g2('day'), g2('hour'), g2('minute'), g2('second')) - guess)
}
// First instant of the calendar month that `instant` falls in, in `timeZone`.
export const startOfLocalMonth = (instant, timeZone) => startOfLocalDay(`${localDate(instant, timeZone).slice(0, 7)}-01`, timeZone)
