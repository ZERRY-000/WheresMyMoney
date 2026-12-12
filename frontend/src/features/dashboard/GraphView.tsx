import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { getTotalsByCategory, getTotalsByPeriod } from '@/api'
import { CATEGORY_COLORS } from '@/lib/colors'
import { MONTHS, formatDay, parseDayKey, toDayKey, toMonthKey, type DayRange } from '@/lib/date'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { PeriodTotal, PeriodUnit, TransactionFilter, TxType } from '@/types'

// The Dashboard's Graph view: a donut of the totals per category and a bar chart of
// income against expense per day (ranges up to 31 days) or month. Same filter as the
// Notebook view, and its keys sit under ['dashboard'], so saving in Management refreshes
// it. Loaded with React.lazy, so Recharts is only fetched when the view opens.

const MONEY_IN = '#166534' // --color-money-in
const MONEY_OUT = '#b91c1c' // --color-money-out
const NO_CATEGORY = '#a3a3a3'
const MAX_DAYS = 31

export default function GraphView({ filter, range }: { filter: TransactionFilter; range: DayRange }) {
  const days = daysIn(range)
  const unit: PeriodUnit = days.length <= MAX_DAYS ? 'day' : 'month'

  return (
    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto bg-white p-3 md:grid-cols-2 md:p-5">
      <CategoryDonut filter={filter} />
      <PeriodBars filter={filter} unit={unit} keys={unit === 'day' ? days : monthsIn(range)} />
    </div>
  )
}

function CategoryDonut({ filter }: { filter: TransactionFilter }) {
  const [type, setType] = useState<TxType>('expense')
  const totals = useQuery({
    queryKey: ['dashboard', 'byCategory', filter],
    queryFn: () => getTotalsByCategory(filter),
    placeholderData: keepPreviousData,
  })

  const slices = (totals.data ?? [])
    .filter((t) => t.type === type)
    .map((t) => ({
      key: t.category_id ?? 'none',
      name: t.name ?? 'No category',
      amount: t.amount,
      fill: t.color ? CATEGORY_COLORS[t.color].main : NO_CATEGORY,
    }))
  const sum = slices.reduce((a, s) => a + s.amount, 0)
  const sign = type === 'income' ? '+' : '−'

  return (
    <Card
      title={type === 'expense' ? 'Expense by category' : 'Income by category'}
      stale={totals.isPlaceholderData}
      action={
        <div role="group" aria-label="Type" className="flex border border-neutral-300 text-sm">
          {(['expense', 'income'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={cn('px-3 py-1 capitalize', type === t ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-neutral-100')}
            >
              {t}
            </button>
          ))}
        </div>
      }
    >
      {totals.isPending ? (
        <Empty>Loading…</Empty>
      ) : totals.isError ? (
        <Empty>Could not load the totals.</Empty>
      ) : slices.length === 0 ? (
        <Empty>No {type} in this range.</Empty>
      ) : (
        <>
          <div className="relative h-[220px]">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={slices} dataKey="amount" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={1} stroke="none" animationDuration={500}>
                  {slices.map((s) => (
                    <Cell key={s.key} fill={s.fill} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-neutral-500">Total</span>
              <span className={cn('text-lg font-medium tabular-nums', type === 'income' ? 'text-money-in' : 'text-money-out')}>
                {sign}
                {formatSatang(sum)}
              </span>
            </div>
          </div>
          <ul aria-label={`${type} by category`} className="mt-3 flex flex-col">
            {slices.map((s) => (
              <li key={s.key} className="flex items-center gap-2 border-b border-neutral-100 py-1.5 text-sm last:border-b-0">
                <span className="size-3 shrink-0 rounded-full" style={{ background: s.fill }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="w-12 text-right tabular-nums text-neutral-500">{percent(s.amount, sum)}</span>
                <span className="w-28 text-right tabular-nums">{formatSatang(s.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function PeriodBars({ filter, unit, keys }: { filter: TransactionFilter; unit: PeriodUnit; keys: string[] }) {
  const totals = useQuery({
    queryKey: ['dashboard', 'byPeriod', unit, filter],
    queryFn: () => getTotalsByPeriod(filter, unit),
    placeholderData: keepPreviousData,
  })

  // The API leaves empty periods out; every day or month of the range gets a bar slot.
  const byKey = new Map<string, PeriodTotal>((totals.data ?? []).map((p) => [unit === 'day' ? p.period : toMonthKey(p.period), p]))
  const data = keys.map((key) => {
    const p = byKey.get(key)
    return { key, income: p?.income ?? 0, expense: p?.expense ?? 0 } // satang
  })
  const empty = (totals.data ?? []).length === 0

  return (
    <Card title={unit === 'day' ? 'Income and expense per day' : 'Income and expense per month'} stale={totals.isPlaceholderData}>
      {totals.isPending ? (
        <Empty>Loading…</Empty>
      ) : totals.isError ? (
        <Empty>Could not load the totals.</Empty>
      ) : empty ? (
        <Empty>No transactions in this range.</Empty>
      ) : (
        <>
          <div className="h-[260px]">
            <ResponsiveContainer>
              <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={1}>
                <CartesianGrid vertical={false} stroke="#e5e5e5" />
                <XAxis
                  dataKey="key"
                  tickFormatter={(k: string) => (unit === 'day' ? dayTick(k) : monthTick(k))}
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={12}
                />
                <YAxis tickFormatter={compactBaht} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
                <Tooltip
                  cursor={{ fill: 'rgba(0,0,0,0.05)' }}
                  itemSorter={(item) => (item.dataKey === 'income' ? 0 : 1)}
                  labelFormatter={(k) => (unit === 'day' ? formatDay(String(k)) : monthTick(String(k), true))}
                  formatter={(v, name) => [formatSatang(Number(v)), name === 'income' ? 'Income' : 'Expense']}
                />
                <Bar dataKey="income" fill={MONEY_IN} radius={[2, 2, 0, 0]} maxBarSize={28} />
                <Bar dataKey="expense" fill={MONEY_OUT} radius={[2, 2, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex justify-center gap-4 text-sm" aria-hidden>
            <Swatch color={MONEY_IN}>Income</Swatch>
            <Swatch color={MONEY_OUT}>Expense</Swatch>
          </div>
        </>
      )}
    </Card>
  )
}

function Card({ title, action, stale, children }: { title: string; action?: ReactNode; stale?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn('flex flex-col border border-neutral-200 p-4 transition-opacity', stale && 'opacity-60')}>
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-medium">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="flex h-[220px] items-center justify-center text-center text-neutral-400">{children}</p>
}

function Swatch({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-3 rounded-sm" style={{ background: color }} />
      {children}
    </span>
  )
}

/** Every day key of the range, oldest first. */
function daysIn(r: DayRange): string[] {
  const out: string[] = []
  const d = parseDayKey(r.from)
  for (let key = r.from; key <= r.to; d.setDate(d.getDate() + 1), key = toDayKey(d)) out.push(key)
  return out
}

/** Every month key (YYYY-MM) the range touches, oldest first. */
function monthsIn(r: DayRange): string[] {
  const out: string[] = []
  const last = toMonthKey(r.to)
  const d = parseDayKey(r.from)
  d.setDate(1)
  for (let key = toMonthKey(r.from); key <= last; d.setMonth(d.getMonth() + 1), key = toMonthKey(toDayKey(d))) out.push(key)
  return out
}

/** '2026-11-06' -> "6 Nov" */
function dayTick(key: string): string {
  const d = parseDayKey(key)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** '2026-11' -> "Nov 26", or "Nov 2026" in full */
function monthTick(key: string, full = false): string {
  const [y, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]} ${full ? y : y.slice(2)}`
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** Axis ticks: satang in, baht out. 150000 -> "1.5K" */
function compactBaht(satang: number): string {
  return compact.format(satang / 100)
}

function percent(part: number, whole: number): string {
  if (whole === 0) return '0%'
  const p = (part / whole) * 100
  return p < 1 ? '<1%' : `${Math.round(p)}%`
}
