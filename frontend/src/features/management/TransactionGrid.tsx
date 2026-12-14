import { useInfiniteQuery } from '@tanstack/react-query'
import { Check, CircleAlert, CircleDashed, Plus, RotateCcw, Trash2, TriangleAlert, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, type Dispatch, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'

import { listTransactions } from '@/api'
import { Button } from '@/components/ui/button'
import { useLoadMore } from '@/hooks/useLoadMore'
import { formatSatang, parseBaht } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Transaction } from '@/types'

import { CategoryTag } from './CategoryChip'
import { fromTransaction, isBlank, rowIssues, type DraftAction, type DraftRow, type Field } from './draftRows'
import { ExtractButton } from './ExtractButton'
import { ImportButton } from './ImportButton'
import type { SavedAction, SavedState } from './savedChanges'

export type FocusRequest = { key: string | 'last'; field: Field } | null

const COLS = 8 // status, date, type, category, topic, detail, amount, actions

// Excel-like grid: new rows on top, saved rows below (newest first). Every row is
// editable in place. Nothing is sent while typing: new rows, edits and deletions pile up
// and go together with the Save button (ManagementPage). A saved row turns amber once
// edited (↺ puts it back) and is struck through when marked for deletion (🗑 again keeps it).
export function TransactionGrid({
  notebookId,
  rows,
  dispatch,
  saved,
  dispatchSaved,
  categories,
  activeKey,
  onActiveChange,
  focusRequest,
  onFocusRequest,
}: {
  notebookId: string
  rows: DraftRow[]
  dispatch: Dispatch<DraftAction>
  saved: SavedState
  dispatchSaved: Dispatch<SavedAction>
  categories: Category[]
  activeKey: string | null
  /** The focused row; `tx` is set for a saved row, so a category chip can edit it. */
  onActiveChange: (key: string, tx?: Transaction) => void
  focusRequest: FocusRequest
  onFocusRequest: (req: FocusRequest) => void
}) {
  const tableRef = useRef<HTMLTableElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLTableRowElement>(null)
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // --- saved rows, one page at a time --------------------------------------------------
  const list = useInfiniteQuery({
    queryKey: ['transactions', notebookId],
    queryFn: ({ pageParam }) => listTransactions({ notebookIds: [notebookId], cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  })
  const savedTxs = list.data?.pages.flatMap((p) => p.items) ?? []
  const { hasNextPage, isFetchingNextPage } = list
  useLoadMore(sentinelRef, scrollRef, list)
  // the editable form of each saved row: its pending edit, or the row as saved
  const savedRows = savedTxs.map((tx) => ({ tx, row: saved.edits[tx.id]?.row ?? fromTransaction(tx).row }))

  // --- new rows ------------------------------------------------------------------------------
  const status = rows.map((r) => {
    const issues = rowIssues(r, byId)
    const blank = isBlank(r)
    // A row the backend rejected waits for an edit, so Save doesn't send it back unchanged.
    return { issues, blank, ready: !blank && Object.keys(issues).length === 0 && !r.serverError }
  })
  const readyCount = status.filter((s) => s.ready).length
  const startedCount = status.filter((s) => !s.blank).length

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

  // Enter / Shift+Enter move down / up a row in the same column (Enter on the last new row
  // adds one). Arrow up/down do the same in text cells; date and select cells keep their
  // arrows. Esc leaves the cell. `keys` is the rows of the section (new or saved) in order.
  function navigate(e: KeyboardEvent<HTMLTableSectionElement>, keys: string[], onPastEnd?: (field: Field) => void) {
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
    const next = keys.indexOf(key) + dir
    if (next < 0) return
    if (next >= keys.length) {
      if (e.key === 'Enter') onPastEnd?.(field)
      return
    }
    onFocusRequest({ key: keys[next], field })
  }

  const focusTracker = (txById?: Map<string, Transaction>) => (e: FocusEvent) => {
    const key = (e.target as HTMLElement).dataset.key
    if (key) onActiveChange(key, txById?.get(key))
  }
  const txByKey = new Map(savedRows.map((s) => [s.row.key, s.tx]))

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* toolbar; Save is the fixed button at the bottom-right */}
      <div className="flex select-none flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-3">
        <Button variant="outline" onClick={() => addRow()}>
          <Plus /> Add row
        </Button>
        <ImportButton notebookId={notebookId} categories={categories} dispatch={dispatch} />
        <ExtractButton notebookId={notebookId} dispatch={dispatch} />
        <span className="text-sm text-neutral-500">
          {readyCount} of {startedCount} new row{startedCount === 1 ? '' : 's'} ready
        </span>
        <span className="hidden text-xs text-neutral-400 xl:inline">
          Type into any row · Click a category to put it in the selected row · Enter = next row
        </span>
      </div>

      {/* pb-24 keeps the last rows clear of the fixed Save button */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-24">
        <table ref={tableRef} className="w-full min-w-[900px] border-collapse text-sm">
          <colgroup>
            <col className="w-9" />
            <col className="w-[150px]" />
            <col className="w-[110px]" />
            <col className="w-[190px]" />
            <col />
            <col />
            <col className="w-[140px]" />
            <col className="w-[72px]" />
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

          {/* new rows */}
          <tbody
            aria-label="New rows"
            onKeyDown={(e) => navigate(e, rows.map((r) => r.key), addRow)}
            onFocus={focusTracker()}
          >
            {rows.map((r, i) => (
              <RowView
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
          <tbody
            aria-label="Saved rows"
            onKeyDown={(e) => navigate(e, savedRows.map((s) => s.row.key))}
            onFocus={focusTracker(txByKey)}
          >
            <tr>
              <td colSpan={COLS} className="select-none border-y border-neutral-300 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-500">
                Saved · newest first
              </td>
            </tr>
            {savedRows.map(({ tx, row }, i) => {
              const edited = !!saved.edits[tx.id]
              return (
                <RowView
                  key={tx.id}
                  row={row}
                  index={i}
                  active={row.key === activeKey}
                  ready={false}
                  blank={false}
                  issues={edited ? rowIssues(row, byId) : {}}
                  categories={categories}
                  byId={byId}
                  onChange={(patch) => dispatchSaved({ kind: 'edit', notebookId, tx, patch })}
                  onTouch={() => {}}
                  onRemove={() => dispatchSaved({ kind: 'toggleDelete', notebookId, tx })}
                  saved={{
                    edited,
                    deleted: !!saved.deletes[tx.id],
                    onRevert: () => dispatchSaved({ kind: 'revert', txId: tx.id }),
                  }}
                />
              )
            })}
            {list.isPending && <MessageRow>Loading…</MessageRow>}
            {list.isError && <MessageRow>Could not load transactions.</MessageRow>}
            {list.isSuccess && savedRows.length === 0 && <MessageRow>No transactions in this notebook yet.</MessageRow>}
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
  'block h-9 w-full bg-transparent px-2 outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-lime-text disabled:cursor-default'
const invalidCell = 'bg-red-50 ring-1 ring-inset ring-red-400'
const iconBtn = 'inline-flex size-8 items-center justify-center focus-visible:outline-2 focus-visible:outline-black'

/**
 * One editable row. A new row (no `saved`) has the × to remove it. A saved row (`saved`
 * set) has 🗑 to mark it for deletion, ↺ to undo an edit, and its look shows the pending
 * change: amber when edited, struck through when marked for deletion.
 */
function RowView({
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
  saved,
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
  /** New row: remove it. Saved row: mark for deletion, or keep it again. */
  onRemove: () => void
  saved?: { edited: boolean; deleted: boolean; onRevert: () => void }
}) {
  const deleted = !!saved?.deleted
  // Problems show only on cells the user has left, except a category/type clash, which
  // the user just caused and should see straight away. A row with nothing typed shows none:
  // passing through it with Enter shouldn't paint it red. (A saved row counts as touched.)
  const shown = (f: Field) => (!blank && !deleted && (row.touched[f] || f === 'category') ? issues[f] : undefined)
  const cell = (f: Field) => ({
    'data-key': row.key,
    'data-field': f,
    'aria-invalid': shown(f) ? true : undefined,
    title: shown(f),
    disabled: deleted,
    onBlur: () => onTouch(f),
  })
  const category = row.categoryId ? byId.get(row.categoryId) : undefined
  const options = categories.filter((c) => !row.type || c.type === row.type || c.id === row.categoryId)
  const missing = Object.values(issues)

  let statusIcon: ReactNode = null
  let statusTitle: string | undefined
  if (row.serverError) {
    statusIcon = <CircleAlert className="mx-auto size-4 text-red-500" aria-label={`Rejected: ${row.serverError}`} />
    statusTitle = row.serverError
  } else if (saved) {
    if (deleted) {
      statusIcon = <Trash2 className="mx-auto size-4 text-red-400" aria-label="Will be deleted" />
      statusTitle = 'Will be deleted when you save'
    } else if (saved.edited) {
      statusIcon = <span aria-label="Edited" className={cn('mx-auto block size-2.5 rounded-full', missing.length ? 'bg-red-500' : 'bg-amber-500')} />
      statusTitle = ['Edited, not saved yet', ...missing].join('\n')
    }
  } else if (row.warning) {
    // an imported row to check (its category matched none); it can still be saved as is
    statusIcon = <TriangleAlert className="mx-auto size-4 text-amber-500" aria-label={`Check: ${row.warning}`} />
    statusTitle = [row.warning, ...(ready ? ['Ready to save'] : missing)].join('\n')
  } else if (ready) {
    statusIcon = <Check className="mx-auto size-4 text-lime-text" aria-label="Ready" />
    statusTitle = 'Ready to save'
  } else if (blank) {
    statusIcon = <span className="text-xs text-neutral-300">{index + 1}</span>
    statusTitle = `Row ${index + 1}`
  } else {
    statusIcon = <CircleDashed className="mx-auto size-4 text-neutral-400" aria-label="Incomplete" />
    statusTitle = missing.join('\n')
  }

  return (
    <tr
      className={cn(
        'group',
        row.serverError
          ? 'bg-red-50'
          : deleted
            ? 'bg-neutral-50 text-neutral-400 line-through'
            : saved?.edited
              ? 'bg-amber-50'
              : ready
                ? 'bg-mint/60'
                : 'bg-white',
        active && !deleted && 'outline-2 -outline-offset-2 outline-lime-text',
      )}
    >
      <td className="select-none border border-neutral-200 text-center" title={statusTitle}>
        {statusIcon}
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('date') && invalidCell)}>
        <input type="date" value={row.date} onChange={(e) => onChange({ date: e.target.value })} className={cellInput} {...cell('date')} />
      </td>

      <td className={cn('border border-neutral-200 p-0', shown('type') && invalidCell)}>
        <select
          value={row.type}
          onChange={(e) => onChange({ type: e.target.value as DraftRow['type'] })}
          className={cn(cellInput, row.type === 'income' && !deleted && 'text-money-in', !row.type && 'text-neutral-400')}
          {...cell('type')}
        >
          <option value="">—</option>
          <option value="expense">expense</option>
          <option value="income">income</option>
        </select>
      </td>

      {/* The select is invisible on top of the chip, so the cell shows the colour but keeps native keyboard use. */}
      <td
        className={cn('group/cell relative border border-neutral-200 p-0', shown('category') ? invalidCell : row.warning && 'bg-amber-50 ring-1 ring-inset ring-amber-400')}
        title={row.warning}
      >
        <div className={cn('pointer-events-none flex h-9 items-center px-2', deleted && 'opacity-50')}>
          {category ? <CategoryTag category={category} /> : <span className="text-neutral-400">—</span>}
        </div>
        <select
          value={row.categoryId ?? ''}
          onChange={(e) => {
            const c = byId.get(e.target.value)
            onChange(c ? { categoryId: c.id, type: c.type } : { categoryId: null })
          }}
          className="absolute inset-0 cursor-pointer opacity-0 focus:opacity-0 disabled:cursor-default"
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
            const formatted = satang !== null ? formatSatang(satang) : null // "1250.5" -> "1,250.50"
            if (formatted !== null && formatted !== row.amount) onChange({ amount: formatted })
          }}
        />
      </td>

      <td className="border border-neutral-200 p-0 text-center no-underline">
        {!saved ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={onRemove}
            aria-label={`Remove row ${index + 1}`}
            className="inline-flex size-9 items-center justify-center text-neutral-300 hover:text-red-500"
          >
            <X className="size-4" />
          </button>
        ) : deleted ? (
          <button type="button" onClick={onRemove} aria-label="Keep this row" title="Keep this row" className={cn(iconBtn, 'text-neutral-500 hover:text-black')}>
            <Undo2 className="size-4" />
          </button>
        ) : (
          <span className="inline-flex">
            {saved.edited && (
              <button type="button" onClick={saved.onRevert} aria-label="Undo the edits" title="Undo the edits" className={cn(iconBtn, 'text-amber-600 hover:text-black')}>
                <RotateCcw className="size-4" />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              onClick={onRemove}
              aria-label="Delete this row"
              title="Delete (when you save)"
              className={cn(iconBtn, 'text-neutral-300 opacity-0 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100')}
            >
              <Trash2 className="size-4" />
            </button>
          </span>
        )}
      </td>
    </tr>
  )
}
