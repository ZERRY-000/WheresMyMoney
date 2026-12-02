import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, CircleDashed, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, type Dispatch, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ApiError, createTransactionsBatch, listTransactions } from '@/api'
import { Button } from '@/components/ui/button'
import { useLoadMore } from '@/hooks/useLoadMore'
import { dateFmt, timeFmt } from '@/lib/date'
import { formatSatang, parseBaht } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Transaction } from '@/types'

import { CategoryTag } from './CategoryChip'
import { isBlank, rowIssues, toInput, type DraftAction, type DraftRow, type Field } from './draftRows'

export type FocusRequest = { key: string | 'last'; field: Field } | null

const COLS = 8 // status, date, type, category, topic, detail, amount, remove

// Excel-like grid: unsaved rows on top (editable), saved rows below (read-only, newest first).
export function TransactionGrid({
  notebookId,
  rows,
  dispatch,
  categories,
  activeKey,
  onActiveChange,
  focusRequest,
  onFocusRequest,
}: {
  notebookId: string
  rows: DraftRow[]
  dispatch: Dispatch<DraftAction>
  categories: Category[]
  activeKey: string | null
  onActiveChange: (key: string) => void
  focusRequest: FocusRequest
  onFocusRequest: (req: FocusRequest) => void
}) {
  const queryClient = useQueryClient()
  const tableRef = useRef<HTMLTableElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLTableRowElement>(null)
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // --- saved rows, one page at a time --------------------------------------------------
  const saved = useInfiniteQuery({
    queryKey: ['transactions', notebookId],
    queryFn: ({ pageParam }) => listTransactions({ notebookIds: [notebookId], cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  })
  const savedRows = saved.data?.pages.flatMap((p) => p.items) ?? []
  const { hasNextPage, isFetchingNextPage } = saved
  useLoadMore(sentinelRef, scrollRef, saved)

  // --- draft rows ------------------------------------------------------------------------
  const status = rows.map((r) => {
    const issues = rowIssues(r, byId)
    const blank = isBlank(r)
    // A row the backend rejected waits for an edit, so Save doesn't send it back unchanged.
    return { issues, blank, ready: !blank && Object.keys(issues).length === 0 && !r.serverError }
  })
  const readyRows = rows.filter((_, i) => status[i].ready)
  const startedCount = status.filter((s) => !s.blank).length

  const save = useMutation({
    mutationFn: (v: { notebookId: string; rows: DraftRow[] }) =>
      createTransactionsBatch(v.notebookId, v.rows.map(toInput)),
    onSuccess: (created, v) => {
      dispatch({ kind: 'removeMany', notebookId: v.notebookId, keys: v.rows.map((r) => r.key) })
      void queryClient.invalidateQueries({ queryKey: ['transactions', v.notebookId] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Saved ${created.length} row${created.length > 1 ? 's' : ''}`)
    },
    onError: (err, v) => {
      // All or nothing: a 400 lists every bad item by its index in what was sent.
      if (err instanceof ApiError && err.itemErrors.length > 0) {
        const errors = err.itemErrors.flatMap((e) => (v.rows[e.index] ? [{ key: v.rows[e.index].key, message: e.message }] : []))
        dispatch({ kind: 'rejected', notebookId: v.notebookId, errors })
        const n = errors.length
        toast.error(`${n} row${n > 1 ? 's' : ''} rejected, nothing was saved. Fix the red rows and save again.`)
        return
      }
      toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`)
    },
  })

  function onSave() {
    // Show what's missing on the rows that won't be sent.
    dispatch({ kind: 'touchAll', notebookId })
    if (readyRows.length > 0) save.mutate({ notebookId, rows: readyRows })
  }

  // Focus starts on Topic: the date is pre-filled and the category usually comes from a chip.
  function addRow(field: Field = 'topic') {
    // A new row starts on the previous row's date: entries are usually keyed in day by day.
    dispatch({ kind: 'add', notebookId, row: rows.length ? { date: rows[rows.length - 1].date } : {} })
    onFocusRequest({ key: 'last', field })
  }

  // Focus a cell once the row it points at has rendered.
  useEffect(() => {
    if (!focusRequest) return
    const key = focusRequest.key === 'last' ? rows[rows.length - 1]?.key : focusRequest.key
    const el = tableRef.current?.querySelector<HTMLElement>(`[data-key="${key}"][data-field="${focusRequest.field}"]`)
    if (el) {
      el.focus()
      onFocusRequest(null)
    }
  }, [focusRequest, rows, onFocusRequest])

  // Enter / Shift+Enter move down / up a row in the same column (Enter on the last row adds
  // one). Arrow up/down do the same in text cells; date and select cells keep their arrows.
  function onKeyDown(e: KeyboardEvent<HTMLTableSectionElement>) {
    const t = e.target as HTMLElement
    const { key, field } = t.dataset as { key?: string; field?: Field }
    if (!key || !field) return
    if (e.key === 'Escape') {
      t.blur()
      return
    }
    const textual = field === 'topic' || field === 'detail' || field === 'amount'
    let dir = 0
    if (e.key === 'Enter') dir = e.shiftKey ? -1 : 1
    else if (textual && e.key === 'ArrowDown') dir = 1
    else if (textual && e.key === 'ArrowUp') dir = -1
    if (dir === 0) return
    e.preventDefault()
    const next = rows.findIndex((r) => r.key === key) + dir
    if (next < 0) return
    if (next >= rows.length) {
      if (e.key === 'Enter') addRow(field)
      return
    }
    onFocusRequest({ key: rows[next].key, field })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* toolbar */}
      <div className="flex select-none flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-3">
        <Button variant="outline" onClick={() => addRow()}>
          <Plus /> Add row
        </Button>
        <span className="text-sm text-neutral-500">
          {readyRows.length} of {startedCount} row{startedCount === 1 ? '' : 's'} ready
        </span>
        <span className="hidden text-xs text-neutral-400 xl:inline">
          Click a category to put it in the selected row · Enter = next row
        </span>
        <button
          type="button"
          onClick={onSave}
          disabled={readyRows.length === 0 || save.isPending}
          className="ml-auto inline-flex h-10 items-center gap-2 bg-[#101010] px-5 text-base text-white shadow-[4px_4px_0_0_var(--color-lime)] transition-[transform,box-shadow,opacity] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[2px_2px_0_0_var(--color-lime)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {save.isPending && <Loader2 className="size-4 animate-spin" />}
          Save ({readyRows.length})
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <table ref={tableRef} className="w-full min-w-[900px] border-collapse text-sm">
          <colgroup>
            <col className="w-9" />
            <col className="w-[150px]" />
            <col className="w-[110px]" />
            <col className="w-[190px]" />
            <col />
            <col />
            <col className="w-[140px]" />
            <col className="w-9" />
          </colgroup>
          <thead className="sticky top-0 z-10 select-none bg-neutral-100">
            <tr>
              {['', 'Date', 'Type', 'Category', 'Topic', 'Detail', 'Amount (฿)', ''].map((h, i) => (
                <th
                  key={i}
                  className={cn(
                    'h-9 border border-neutral-300 px-2 text-left font-medium text-neutral-600',
                    i === 6 && 'text-right',
                  )}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>

          {/* draft rows */}
          <tbody
            onKeyDown={onKeyDown}
            onFocus={(e) => {
              const key = (e.target as HTMLElement).dataset.key
              if (key) onActiveChange(key)
            }}
          >
            {rows.map((r, i) => (
              <DraftRowView
                key={r.key}
                row={r}
                index={i}
                active={r.key === activeKey}
                ready={status[i].ready}
                blank={status[i].blank}
                issues={status[i].issues}
                categories={categories}
                byId={byId}
                onChange={(patch) => dispatch({ kind: 'update', notebookId, key: r.key, patch })}
                onTouch={(field) => dispatch({ kind: 'touch', notebookId, key: r.key, field })}
                onRemove={() => dispatch({ kind: 'remove', notebookId, key: r.key })}
              />
            ))}
          </tbody>

          {/* saved rows */}
          <tbody>
            <tr>
              <td colSpan={COLS} className="select-none border-y border-neutral-300 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-500">
                Saved · newest first
              </td>
            </tr>
            {savedRows.map((t) => (
              <SavedRowView key={t.id} tx={t} category={t.category_id ? byId.get(t.category_id) : undefined} />
            ))}
            {saved.isPending && <MessageRow>Loading…</MessageRow>}
            {saved.isError && <MessageRow>Could not load transactions.</MessageRow>}
            {saved.isSuccess && savedRows.length === 0 && <MessageRow>No transactions in this notebook yet.</MessageRow>}
            {hasNextPage && (
              <tr ref={sentinelRef}>
                <td colSpan={COLS} className="py-3 text-center text-xs text-neutral-400">
                  {isFetchingNextPage ? 'Loading more…' : ''}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function MessageRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td colSpan={COLS} className="py-6 text-center text-neutral-400">
        {children}
      </td>
    </tr>
  )
}

const cellInput =
  'block h-9 w-full bg-transparent px-2 outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-lime-text'
const invalidCell = 'bg-red-50 ring-1 ring-inset ring-red-400'

function DraftRowView({
  row,
  index,
  active,
  ready,
  blank,
  issues,
  categories,
  byId,
  onChange,
  onTouch,
  onRemove,
}: {
  row: DraftRow
  index: number
  active: boolean
  ready: boolean
  blank: boolean
  issues: Partial<Record<Field, string>>
  categories: Category[]
  byId: Map<string, Category>
  onChange: (patch: Partial<DraftRow>) => void
  onTouch: (field: Field) => void
  onRemove: () => void
}) {
  // Problems show only on cells the user has left, except a category/type clash, which
  // the user just caused and should see straight away. A row with nothing typed shows none:
  // passing through it with Enter shouldn't paint it red.
  const shown = (f: Field) => (!blank && (row.touched[f] || f === 'category') ? issues[f] : undefined)
  const cell = (f: Field) => ({
    'data-key': row.key,
    'data-field': f,
    'aria-invalid': shown(f) ? true : undefined,
    title: shown(f),
    onBlur: () => onTouch(f),
  })
  const category = row.categoryId ? byId.get(row.categoryId) : undefined
  const options = categories.filter((c) => !row.type || c.type === row.type || c.id === row.categoryId)
  const missing = Object.values(issues)

  return (
    <tr
      className={cn(
        'group',
        row.serverError ? 'bg-red-50' : ready ? 'bg-mint/60' : 'bg-white',
        active && 'outline-2 -outline-offset-2 outline-lime-text',
      )}
    >
      <td
        className="select-none border border-neutral-200 text-center"
        title={row.serverError ?? (ready ? 'Ready to save' : blank ? `Row ${index + 1}` : missing.join('\n'))}
      >
        {row.serverError ? (
          <CircleAlert className="mx-auto size-4 text-red-500" aria-label={`Rejected: ${row.serverError}`} />
        ) : ready ? (
          <Check className="mx-auto size-4 text-lime-text" aria-label="Ready" />
        ) : blank ? (
          <span className="text-xs text-neutral-300">{index + 1}</span>
        ) : (
          <CircleDashed className="mx-auto size-4 text-neutral-400" aria-label="Incomplete" />
        )}
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('date') && invalidCell)}>
        <input type="date" value={row.date} onChange={(e) => onChange({ date: e.target.value })} className={cellInput} {...cell('date')} />
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('type') && invalidCell)}>
        <select
          value={row.type}
          onChange={(e) => onChange({ type: e.target.value as DraftRow['type'] })}
          className={cn(cellInput, row.type === 'income' && 'text-green-700', !row.type && 'text-neutral-400')}
          {...cell('type')}
        >
          <option value="">—</option>
          <option value="expense">expense</option>
          <option value="income">income</option>
        </select>
      </td>

      {/* The select is invisible on top of the chip, so the cell shows the colour but keeps native keyboard use. */}
      <td className={cn('group/cell relative border border-neutral-200 p-0', shown('category') && invalidCell)}>
        <div className="pointer-events-none flex h-9 items-center px-2">
          {category ? <CategoryTag category={category} /> : <span className="text-neutral-400">—</span>}
        </div>
        <select
          value={row.categoryId ?? ''}
          onChange={(e) => {
            const c = byId.get(e.target.value)
            onChange(c ? { categoryId: c.id, type: c.type } : { categoryId: null })
          }}
          className="absolute inset-0 cursor-pointer opacity-0 focus:opacity-0"
          {...cell('category')}
          aria-label="Category"
        >
          <option value="">— none —</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.type})
            </option>
          ))}
        </select>
        <div className="pointer-events-none absolute inset-0 hidden ring-2 ring-inset ring-lime-text group-focus-within/cell:block" />
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('topic') && invalidCell)}>
        <input
          value={row.topic}
          onChange={(e) => onChange({ topic: e.target.value })}
          placeholder={blank ? 'e.g. ข้าวมันไก่' : ''}
          maxLength={120}
          className={cn(cellInput, 'placeholder:text-neutral-300')}
          {...cell('topic')}
        />
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('detail') && invalidCell)}>
        <input value={row.detail} onChange={(e) => onChange({ detail: e.target.value })} className={cellInput} {...cell('detail')} />
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('amount') && invalidCell)}>
        <input
          value={row.amount}
          inputMode="decimal"
          onChange={(e) => onChange({ amount: e.target.value })}
          className={cn(cellInput, 'text-right tabular-nums')}
          {...cell('amount')}
          onBlur={() => {
            onTouch('amount')
            const satang = parseBaht(row.amount)
            if (satang !== null) onChange({ amount: formatSatang(satang) }) // "1250.5" -> "1,250.50"
          }}
        />
      </td>

      <td className="border border-neutral-200 p-0 text-center">
        <button
          type="button"
          tabIndex={-1}
          onClick={onRemove}
          aria-label={`Remove row ${index + 1}`}
          className="inline-flex size-9 items-center justify-center text-neutral-300 hover:text-red-500"
        >
          <X className="size-4" />
        </button>
      </td>
    </tr>
  )
}

function SavedRowView({ tx, category }: { tx: Transaction; category?: Category }) {
  const at = new Date(tx.occurred_at)
  const td = 'h-9 border border-neutral-200 px-2'
  return (
    <tr className="text-neutral-700 hover:bg-neutral-50">
      <td className={td} />
      <td className={cn(td, 'whitespace-nowrap')}>
        {dateFmt.format(at)} <span className="text-xs text-neutral-400">{timeFmt.format(at)}</span>
      </td>
      <td className={cn(td, tx.type === 'income' && 'text-green-700')}>{tx.type}</td>
      <td className={td}>{category ? <CategoryTag category={category} /> : <span className="text-neutral-300">—</span>}</td>
      <td className={cn(td, 'max-w-0 truncate')}>{tx.topic}</td>
      <td className={cn(td, 'max-w-0 truncate text-neutral-500')}>{tx.detail}</td>
      <td className={cn(td, 'text-right tabular-nums', tx.type === 'income' ? 'text-green-700' : 'text-neutral-900')}>
        {tx.type === 'income' ? '+' : '−'}
        {formatSatang(tx.amount)}
      </td>
      <td className={td} />
    </tr>
  )
}
