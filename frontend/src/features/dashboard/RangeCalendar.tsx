import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'

import {
  formatDay,
  formatMonth,
  isWholeMonths,
  monthCoverage,
  monthGrid,
  monthKeyOf,
  monthsToDays,
  MONTHS,
  parseDayKey,
  sortRange,
  todayKey,
  toMonthKey,
  type DayRange,
} from '@/lib/date'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

type Unit = 'day' | 'month'
type CellState = 'full' | 'partial' | null

const FLIP_FIRST_MS = 450 // hold on an arrow this long before the view turns…
const FLIP_REPEAT_MS = 700 // …then keep turning at this pace

// Figma: Calendar (10:444), the shadcn-style month view, with two ways to pick:
// - Day: drag across days. One day is a circle, a range one bar per week row (the draft's
//   square tiles were swapped for this).
// - Month: a 12-month grid, dragged the same way, for whole months.
// While dragging, holding the pointer on ‹ › turns the view (a month, or a year in Month
// mode), so one drag can cross months. The range is committed when the pointer is
// released. Click = one day/month, Shift+click or Shift+Enter stretches from the last pick.
export function RangeCalendar({
  value,
  onChange,
  onDraft,
}: {
  value: DayRange
  onChange: (r: DayRange) => void
  /** The range while the user is still dragging (null once released), for a live preview. */
  onDraft?: (r: DayRange | null) => void
}) {
  const [unit, setUnit] = useState<Unit>(() => (isWholeMonths(value) ? 'month' : 'day'))
  const [view, setView] = useState(() => {
    const d = parseDayKey(value.to)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  // Keys are in the current unit: 'YYYY-MM-DD' in Day mode, 'YYYY-MM' in Month mode.
  const anchor = useRef(unit === 'month' ? toMonthKey(value.from) : value.from)
  const [draft, setDraftState] = useState<DayRange | null>(null)
  const today = todayKey()

  const toDays = (r: DayRange) => (unit === 'month' ? monthsToDays(r) : r)

  function setDraft(r: DayRange | null) {
    setDraftState(r)
    onDraft?.(r && toDays(r))
  }

  // --- hold an arrow to turn the view ---------------------------------------------------
  const flip = useRef<{ dir: number; timer: number } | null>(null)
  const [flipDir, setFlipDir] = useState(0)

  function shiftView(by: number) {
    setView(({ year, month }) => {
      const d = unit === 'month' ? new Date(year + by, month, 1) : new Date(year, month + by, 1)
      return { year: d.getFullYear(), month: d.getMonth() }
    })
  }

  /** dir = -1 / 1 while the pointer rests on ‹ / ›, 0 anywhere else. */
  function armFlip(dir: number) {
    if ((flip.current?.dir ?? 0) === dir) return
    if (flip.current) clearTimeout(flip.current.timer)
    flip.current = null
    setFlipDir(dir)
    if (!dir) return
    const step = () => {
      shiftView(dir)
      if (flip.current) flip.current.timer = window.setTimeout(step, FLIP_REPEAT_MS)
    }
    flip.current = { dir, timer: window.setTimeout(step, FLIP_FIRST_MS) }
  }

  useEffect(
    () => () => {
      if (flip.current) clearTimeout(flip.current.timer)
    },
    [],
  )

  // --- drag -------------------------------------------------------------------------------
  // Releasing anywhere (even outside the calendar) ends the drag and commits it.
  useEffect(() => {
    if (!draft) return
    const end = () => {
      if (flip.current) clearTimeout(flip.current.timer)
      flip.current = null
      setFlipDir(0)
      setDraftState(null)
      onDraft?.(null)
      onChange(unit === 'month' ? monthsToDays(draft) : draft)
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [draft, unit, onChange, onDraft])

  function rangeTo(key: string, extend: boolean): DayRange {
    if (!extend) anchor.current = key
    return sortRange(anchor.current, key)
  }

  function onCellPointerDown(e: PointerEvent<HTMLButtonElement>, key: string) {
    if (e.button !== 0) return
    e.preventDefault() // no text selection or focus ring while dragging
    setDraft(rangeTo(key, e.shiftKey))
  }

  // Listen on the whole calendar, not on each cell: a touch keeps sending its events to the
  // cell it started on, so what is under the pointer (a cell, or an arrow) is looked up
  // from its position.
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!draft) return
    const el = document.elementFromPoint(e.clientX, e.clientY)
    armFlip(Number(el?.closest<HTMLElement>('[data-flip]')?.dataset.flip ?? 0))
    const key = el?.closest<HTMLElement>('[data-key]')?.dataset.key
    if (!key) return
    const next = sortRange(anchor.current, key)
    if (next.from !== draft.from || next.to !== draft.to) setDraft(next)
  }

  // Pointer clicks were handled on pointerdown/up; this is Enter / Space (detail is 0).
  function onCellClick(e: MouseEvent<HTMLButtonElement>, key: string) {
    if (e.detail !== 0) return
    onChange(toDays(rangeTo(key, e.shiftKey)))
  }

  function switchUnit(u: Unit) {
    if (u === unit) return
    setUnit(u)
    anchor.current = u === 'month' ? toMonthKey(value.from) : value.from
  }

  const cellHandlers = (key: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => onCellPointerDown(e, key),
    onClick: (e: MouseEvent<HTMLButtonElement>) => onCellClick(e, key),
  })

  const thisYear = Number(today.slice(0, 4))
  const firstYear = Math.min(thisYear - 10, view.year)
  const lastYear = Math.max(thisYear + 1, view.year)
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i)
  const step = unit === 'month' ? 'year' : 'month'

  return (
    <div className="flex select-none flex-col items-center" onPointerMove={onPointerMove}>
      <div role="tablist" aria-label="Pick by" className="mb-3 flex w-full rounded-full bg-neutral-100 p-0.5">
        {(['day', 'month'] as const).map((u) => (
          <button
            key={u}
            type="button"
            role="tab"
            aria-selected={unit === u}
            onClick={() => switchUnit(u)}
            className={cn(
              'flex-1 rounded-full py-1 text-sm transition-colors',
              unit === u ? 'bg-white font-medium text-black shadow-sm' : 'text-neutral-500 hover:text-black',
            )}
          >
            {u === 'day' ? 'Day' : 'Month'}
          </button>
        ))}
      </div>

      <div className="flex w-full items-center gap-4">
        <IconButton label={`Previous ${step}`} dir={-1} armed={flipDir === -1} onClick={() => shiftView(-1)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <div className="flex min-w-0 flex-1 gap-2">
          {unit === 'day' && (
            <Select
              label="Month"
              value={view.month}
              onChange={(month) => setView((v) => ({ ...v, month }))}
              options={MONTHS.map((m, i) => [i, m])}
            />
          )}
          <Select
            label="Year"
            value={view.year}
            onChange={(year) => setView((v) => ({ ...v, year }))}
            options={years.map((y) => [y, String(y)])}
          />
        </div>
        <IconButton label={`Next ${step}`} dir={1} armed={flipDir === 1} onClick={() => shiftView(1)}>
          <ChevronRight className="size-5" />
        </IconButton>
      </div>

      <div className="pt-4">
        {unit === 'day' ? (
          <DayGrid view={view} range={draft ?? value} today={today} cellHandlers={cellHandlers} />
        ) : (
          <MonthGrid
            year={view.year}
            // While dragging, the months under the drag; otherwise how much of each month the value covers.
            stateOf={(k) => (draft ? (k >= draft.from && k <= draft.to ? 'full' : null) : monthCoverage(k, value))}
            current={toMonthKey(today)}
            cellHandlers={cellHandlers}
          />
        )}
      </div>

      <p className="pt-3 text-center text-xs text-neutral-400">
        Drag across {unit === 'day' ? 'days' : 'months'} · hold ‹ › to change {step}
      </p>
    </div>
  )
}

type CellHandlers = (key: string) => {
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
}

// No column gap, so selected cells join into one bar; the row gap keeps rows apart.
function DayGrid({
  view,
  range,
  today,
  cellHandlers,
}: {
  view: { year: number; month: number }
  range: DayRange
  today: string
  cellHandlers: CellHandlers
}) {
  const cells = monthGrid(view.year, view.month)
  const isOn = (i: number) => {
    const c = cells[i]
    return !!c && c.inMonth && c.key >= range.from && c.key <= range.to
  }
  return (
    <>
      <div aria-hidden className="grid grid-cols-7">
        {WEEKDAYS.map((d) => (
          <span key={d} className="text-center text-xs leading-5 text-[#757575]">
            {d}
          </span>
        ))}
      </div>
      <div className="grid touch-none grid-cols-7 gap-y-1">
        {cells.map((cell, i) => {
          if (!cell) return <span key={`blank-${i}`} className="size-10" />
          if (!cell.inMonth) {
            return (
              <span key={cell.key} aria-hidden className="flex size-10 items-center justify-center text-[#b3b3b3]">
                {cell.day}
              </span>
            )
          }
          const col = i % 7
          return (
            <Cell
              key={cell.key}
              cellKey={cell.key}
              label={formatDay(cell.key)}
              state={isOn(i) ? 'full' : null}
              roundLeft={col === 0 || !isOn(i - 1)}
              roundRight={col === 6 || !isOn(i + 1)}
              current={cell.key === today}
              className="size-10"
              {...cellHandlers(cell.key)}
            >
              {cell.day}
            </Cell>
          )
        })}
      </div>
    </>
  )
}

function MonthGrid({
  year,
  stateOf,
  current,
  cellHandlers,
}: {
  year: number
  stateOf: (monthKey: string) => CellState
  current: string
  cellHandlers: CellHandlers
}) {
  const keys = MONTHS.map((_, m) => monthKeyOf(year, m))
  const states = keys.map(stateOf)
  const full = (i: number) => states[i] === 'full'
  return (
    <div className="grid touch-none grid-cols-4 gap-y-1">
      {keys.map((k, i) => {
        const col = i % 4
        return (
          <Cell
            key={k}
            cellKey={k}
            label={formatMonth(k)}
            state={states[i]}
            roundLeft={col === 0 || !full(i - 1)}
            roundRight={col === 3 || !full(i + 1)}
            current={k === current}
            className="h-12 w-[70px]"
            {...cellHandlers(k)}
          >
            {MONTHS[i]}
          </Cell>
        )
      })}
    </div>
  )
}

// One day or month. 'full' cells are dark and join their neighbours into a bar with round
// ends; 'partial' (a month the range only touches) is light grey.
function Cell({
  cellKey,
  label,
  state,
  roundLeft,
  roundRight,
  current,
  className,
  children,
  ...handlers
}: {
  cellKey: string
  label: string
  state: CellState
  roundLeft: boolean
  roundRight: boolean
  current: boolean
  className: string
  children: ReactNode
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      data-key={cellKey}
      aria-label={label}
      aria-pressed={state === 'partial' ? 'mixed' : state === 'full'}
      aria-current={current ? 'date' : undefined}
      {...handlers}
      className={cn(
        'flex items-center justify-center text-base text-[#1e1e1e] outline-none transition-colors duration-75 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-text',
        state === 'full'
          ? ['bg-graphite text-[#f5f5f5]', roundLeft && 'rounded-l-full', roundRight && 'rounded-r-full']
          : ['rounded-full', state === 'partial' ? 'bg-neutral-200' : 'hover:bg-neutral-100'],
        state !== 'full' && current && 'ring-1 ring-inset ring-neutral-400',
        className,
      )}
    >
      {children}
    </button>
  )
}

function IconButton({
  label,
  dir,
  armed,
  onClick,
  children,
}: {
  label: string
  dir: number
  armed: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-flip={dir}
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[#1e1e1e] transition-colors hover:bg-neutral-100',
        armed && 'bg-neutral-200 hover:bg-neutral-200',
      )}
    >
      {children}
    </button>
  )
}

// Figma: Calendar Month Field / Calendar Year Field. A native select keeps the keyboard and
// mobile pickers; the chevron is drawn over it.
function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  options: [number, string][]
}) {
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer appearance-none rounded-lg border border-[#d9d9d9] bg-white py-1.5 pl-1.5 pr-6 text-base leading-none text-[#1e1e1e] outline-none focus-visible:ring-2 focus-visible:ring-lime-text"
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-1.5 top-1/2 size-4 -translate-y-1/2" />
    </label>
  )
}
