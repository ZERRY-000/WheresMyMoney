import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { getTotalsByCategory, getTotalsByPeriod } from '@/api'
import { CATEGORY_COLORS } from '@/lib/colors'
import { MONTHS, formatDay, parseDayKey, toDayKey, toMonthKey, type DayRange } from '@/lib/date'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { CategoryTotal, PeriodTotal, PeriodUnit, TransactionFilter, TxType } from '@/types'

// The Dashboard's Graph view: donuts of the expense and income per category and a bar chart of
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
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-white p-3 md:p-5">
      <CategoryDonuts filter={filter} />
      <PeriodBars filter={filter} unit={unit} keys={unit === 'day' ? days : monthsIn(range)} />
    </div>
  )
}

// Expense and income side by side (stacked on phones), each its own donut and list,
// largest first as the API sends them. Each side is 100% of its own type.
function CategoryDonuts({ filter }: { filter: TransactionFilter }) {
  const totals = useQuery({
    queryKey: ['dashboard', 'byCategory', filter],
    queryFn: () => getTotalsByCategory(filter),
    placeholderData: keepPreviousData,
  })

  return (
    <Card title="By category" stale={totals.isPlaceholderData}>
      {totals.isPending ? (
        <Empty>Loading…</Empty>
      ) : totals.isError ? (
        <Empty>Could not load the totals.</Empty>
      ) : (
        <>
          <div className="grid gap-8 sm:grid-cols-2">
            {(['expense', 'income'] as const).map((type) => (
              <TypeDonut key={type} type={type} totals={totals.data.filter((t) => t.type === type)} />
            ))}
          </div>
          <NetLine net={totals.data.reduce((a, t) => a + (t.type === 'income' ? t.amount : -t.amount), 0)} />
        </>
      )}
    </Card>
  )
}

function TypeDonut({ type, totals }: { type: TxType; totals: CategoryTotal[] }) {
  const slices = totals.map((t) => ({
    key: t.category_id ?? 'none',
    name: t.name ?? 'No category',
    amount: t.amount,
    fill: t.color ? CATEGORY_COLORS[t.color].main : NO_CATEGORY,
  }))
  const sum = slices.reduce((a, s) => a + s.amount, 0)
  const income = type === 'income'
  const title = income ? 'Income' : 'Expense'

  return (
    <section aria-label={`${title} by category`} className="flex min-w-0 flex-col">
      <h3 className={cn('text-base font-medium', income ? 'text-money-in' : 'text-money-out')}>{title}</h3>
      {slices.length === 0 ? (
        <Empty>No {type} in this range.</Empty>
      ) : (
        <>
          <div className="relative h-[200px]">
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
              <span className={cn('text-lg font-medium tabular-nums', income ? 'text-money-in' : 'text-money-out')}>
                {income ? '+' : '−'}
                {formatSatang(sum)}
              </span>
            </div>
          </div>
          <ol aria-label={`${type} by category`} className="mt-3 flex flex-col">
            {slices.map((s) => (
              <li key={s.key} className="flex items-center gap-2 border-b border-neutral-100 py-1.5 text-sm last:border-b-0">
                <span className="size-3 shrink-0 rounded-full" style={{ background: s.fill }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="w-11 text-right tabular-nums text-neutral-500">{percent(s.amount, sum)}</span>
                <span className="w-24 text-right tabular-nums">{formatSatang(s.amount)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}

/** Income minus expense for the range, in one line under the donuts. */
function NetLine({ net }: { net: number }) {
  return (
    <p className="mt-4 flex items-baseline justify-between border-t border-neutral-200 pt-3 text-base">
      <span className="font-medium">Net total</span>
      <span className={cn('font-medium tabular-nums', net > 0 ? 'text-money-in' : net < 0 && 'text-money-out')}>
        {net > 0 ? '+' : net < 0 ? '−' : ''}
        {formatSatang(Math.abs(net))}
      </span>
    </p>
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

function Card({ title, stale, children }: { title: string; stale?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn('flex shrink-0 flex-col border border-neutral-200 p-4 transition-opacity', stale && 'opacity-60')}>
      <h2 className="mb-3 text-lg font-medium">{title}</h2>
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
