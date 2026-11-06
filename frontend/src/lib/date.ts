// Calendar days in the UI are local 'YYYY-MM-DD' strings ("day keys"): they sort as text,
// fit in a URL, and have no time zone to get wrong. They become real times only when a
// filter goes to the API (dayRangeToFilter).

export interface DayRange {
  from: string // day key, inclusive
  to: string // day key, inclusive
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

const pad = (n: number) => String(n).padStart(2, '0')

export function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayKey(): string {
  return toDayKey(new Date())
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export function isDayKey(s: string | null): s is string {
  return s !== null && DAY_KEY_RE.test(s) && toDayKey(parseDayKey(s)) === s // rejects 2026-02-31
}

/** '2026-11-06' -> local midnight of that day. */
export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** The same range with from <= to. */
export function sortRange(a: string, b: string): DayRange {
  return a <= b ? { from: a, to: b } : { from: b, to: a }
}

/** Local time as RFC 3339 with its offset, e.g. 2026-11-06T00:00:00+07:00 (what the backend parses). */
function toRfc3339(d: Date): string {
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return (
    `${toDayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

/** Whole days -> the API's from (inclusive) / to (exclusive): midnight of `from` to midnight after `to`. */
export function dayRangeToFilter(r: DayRange): { from: string; to: string } {
  const end = parseDayKey(r.to)
  end.setDate(end.getDate() + 1)
  return { from: toRfc3339(parseDayKey(r.from)), to: toRfc3339(end) }
}

/** '2025-09-09' -> "9 Sep 2025". Month names are fixed: some Intl versions write "Sept". */
export function formatDay(key: string): string {
  const d = parseDayKey(key)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * "6 Nov 2026" for one day, "9 Sep 2025 - 13 Sep 2025" for a range (as in the Figma
 * calender-filter). Whole months read "Oct 2026" / "Sep 2026 - Nov 2026".
 */
export function formatDayRange(r: DayRange): string {
  if (isWholeMonths(r)) {
    const [from, to] = [toMonthKey(r.from), toMonthKey(r.to)]
    return from === to ? formatMonth(from) : `${formatMonth(from)} - ${formatMonth(to)}`
  }
  return r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} - ${formatDay(r.to)}`
}

// --- months ------------------------------------------------------------------------------
// Month keys are 'YYYY-MM'. Like day keys they sort as text, so the same range code
// (sortRange, from <= key <= to) works on both.

export function toMonthKey(dayKey: string): string {
  return dayKey.slice(0, 7)
}

export function monthKeyOf(year: number, month: number): string {
  return `${year}-${pad(month + 1)}`
}

/** '2026-10' -> '2026-10-31' */
export function lastDayOfMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  return toDayKey(new Date(y, m, 0))
}

/** A range of month keys -> the days it covers: the 1st of `from` to the last day of `to`. */
export function monthsToDays(r: DayRange): DayRange {
  return { from: `${r.from}-01`, to: lastDayOfMonth(r.to) }
}

/** True when the range starts on a 1st and ends on a month's last day. */
export function isWholeMonths(r: DayRange): boolean {
  return r.from.endsWith('-01') && r.to === lastDayOfMonth(toMonthKey(r.to))
}

/** How much of a month a day range covers. */
export function monthCoverage(monthKey: string, r: DayRange): 'full' | 'partial' | null {
  const first = `${monthKey}-01`
  const last = lastDayOfMonth(monthKey)
  if (r.to < first || r.from > last) return null
  return r.from <= first && r.to >= last ? 'full' : 'partial'
}

/** '2026-10' -> "Oct 2026" */
export function formatMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

export interface MonthCell {
  key: string
  day: number
  inMonth: boolean
}

/**
 * The cells of one month, Sunday first: null for the blanks before day 1, then the month's
 * days, then next month's days up to the end of the last week (shown greyed out).
 */
export function monthGrid(year: number, month: number): (MonthCell | null)[] {
  const first = new Date(year, month, 1)
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (MonthCell | null)[] = Array.from({ length: first.getDay() }, () => null)
  for (let d = 1; d <= days; d++) cells.push({ key: toDayKey(new Date(year, month, d)), day: d, inMonth: true })
  for (let d = 1; cells.length % 7 !== 0; d++) {
    cells.push({ key: toDayKey(new Date(year, month + 1, d)), day: d, inMonth: false })
  }
  return cells
}

// Saved transactions in the grids: "06 Nov 2026" + "14:05".
export const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
export const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
