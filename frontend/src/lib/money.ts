// Money is integer satang everywhere (CLAUDE.md). These helpers are the only place that
// turns typed baht text into satang, and they do it on the digits, never with float math.

const BAHT_RE = /^(\d{1,12})(?:\.(\d{0,2}))?$/

/** "1,250.5" -> 125050. Returns null for anything that isn't a positive amount with at most 2 decimals. */
export function parseBaht(text: string): number | null {
  const m = BAHT_RE.exec(text.trim().replaceAll(',', ''))
  if (!m) return null
  const satang = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return satang > 0 ? satang : null
}

const groupFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** 125050 -> "1,250.50", -5 -> "-0.05" */
export function formatSatang(satang: number): string {
  // Split into whole baht and cents with integer maths, so no float rounding can creep in.
  const abs = Math.abs(satang)
  const baht = groupFmt.format(Math.trunc(abs / 100))
  const cents = String(abs % 100).padStart(2, '0')
  return `${satang < 0 ? '-' : ''}${baht}.${cents}`
}
