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
