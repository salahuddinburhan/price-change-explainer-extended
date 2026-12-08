// Effective dates are calendar dates (YYYY-MM-DD) in Asia/Kuala_Lumpur: a price takes effect at
// 00:00 MYT on its date. Timestamps are stored in UTC (ISO 8601).
export const TZ = 'Asia/Kuala_Lumpur'
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(s: string): boolean {
  if (!ISO_DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Today's calendar date in Malaysia (YYYY-MM-DD). */
export function todayMyt(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function nowUtc(): string {
  return new Date().toISOString()
}

/** '31.12.2025' -> '2025-12-31' */
export function sapDate(s: string): string | null {
  const t = s.trim()
  if (!t) return null
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(t)
  if (!m) throw new Error(`not an SAP date: ${s}`)
  return `${m[3]}-${m[2]}-${m[1]}`
}

/** 'YYYY-MM-DD' -> 'DD.MM.YYYY' (SAP layout) */
export function toSapDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

/** Add days to a calendar date. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
