import { CircleAlert, Loader2, Sparkles, TriangleAlert } from 'lucide-react'
import { useState, type Dispatch } from 'react'

import { dateFmt, parseDayKey } from '@/lib/date'
import { formatSatang, parseBaht } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category } from '@/types'

import { CategoryTag } from './CategoryChip'
import { DraftRowDialog } from './DraftRowDialog'
import { isBlank, rowIssues, type DraftAction, type DraftRow } from './draftRows'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Phones: the notebook's new rows (read by AI), above its saved cards. A head says how many
 * there are, each row looks like a card and opens in a popup to fix, and the tail saves them
 * all in one go (all or nothing). Hidden when there are none.
 */
export function MobileDraftZone({
  notebookId,
  rows,
  categories,
  dispatch,
  saving,
  onSave,
}: {
  notebookId: string
  rows: DraftRow[]
  categories: Category[]
  dispatch: Dispatch<DraftAction>
  saving: boolean
  onSave: (rows: DraftRow[]) => void
}) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const byId = new Map(categories.map((c) => [c.id, c]))
  const started = rows.filter((r) => !isBlank(r))
  if (started.length === 0) return null

  const problem = (r: DraftRow) => r.serverError ?? Object.values(rowIssues(r, byId))[0]
  const bad = started.filter(problem).length
  const open = started.find((r) => r.key === openKey) ?? null

  return (
    <section aria-label="New rows" className="border-b-4 border-black">
      {/* head */}
      <div className="flex min-h-12 select-none items-center gap-2 bg-forest px-4 py-2 text-white">
        <Sparkles aria-hidden className="size-4 shrink-0 text-lime" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">New</span> · {plural(started.length, 'row')} to check
        </p>
        {confirmDiscard ? (
          <span className="flex shrink-0 items-center gap-3 text-sm">
            Discard all?
            <button
              type="button"
              onClick={() => {
                dispatch({ kind: 'removeMany', notebookId, keys: started.map((r) => r.key) })
                setConfirmDiscard(false)
              }}
              className="font-medium text-lime underline underline-offset-4"
            >
              Yes
            </button>
            <button type="button" onClick={() => setConfirmDiscard(false)} className="underline underline-offset-4">
              No
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            disabled={saving}
            className="shrink-0 text-sm text-white/80 underline underline-offset-4 disabled:opacity-40"
          >
            Discard all
          </button>
        )}
      </div>

      {/* rows */}
      <ul>
        {started.map((r) => (
          <DraftCard key={r.key} row={r} category={r.categoryId ? byId.get(r.categoryId) : undefined} problem={problem(r)} onOpen={() => setOpenKey(r.key)} />
        ))}
      </ul>

      {/* tail */}
      <div className="flex flex-col gap-2 bg-lime/15 px-4 pb-5 pt-4">
        {bad > 0 && (
          <p className="flex items-center gap-1.5 text-sm text-red-600">
            <CircleAlert aria-hidden className="size-4" /> Fix {plural(bad, 'row')} first: tap {bad === 1 ? 'it' : 'them'} to edit.
          </p>
        )}
        <button
          type="button"
          onClick={() => onSave(started)}
          disabled={bad > 0 || saving}
          className="flex h-[52px] w-full select-none items-center justify-center gap-2 bg-[#101010] text-xl text-white shadow-[5px_5px_0_0_var(--color-lime)] transition-transform active:translate-x-0.5 active:translate-y-0.5 active:shadow-[3px_3px_0_0_var(--color-lime)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving && <Loader2 aria-hidden className="size-5 animate-spin" />}
          Save {plural(started.length, 'row')}
        </button>
      </div>

      <DraftRowDialog
        row={open}
        categories={categories}
        onChange={(patch) => open && dispatch({ kind: 'update', notebookId, key: open.key, patch })}
        onRemove={() => {
          if (open) dispatch({ kind: 'remove', notebookId, key: open.key })
          setOpenKey(null)
        }}
        onClose={() => setOpenKey(null)}
      />
    </section>
  )
}

/** A new row as a card: like TransactionCard, with a lime edge, amber for a warning, red for a problem. */
function DraftCard({ row, category, problem, onOpen }: { row: DraftRow; category?: Category; problem?: string; onOpen: () => void }) {
  const income = row.type === 'income'
  const satang = parseBaht(row.amount)
  return (
    <li className={cn('border-b border-neutral-200 border-l-4 border-l-lime', row.warning && !problem && 'bg-amber-50', problem && 'bg-red-50')}>
      <button type="button" onClick={onOpen} className="flex w-full flex-col gap-1.5 px-4 py-3 text-left">
        <span className="flex w-full items-baseline justify-between gap-3">
          <span className={cn('min-w-0 truncate text-base', row.topic.trim() ? 'text-black' : 'text-neutral-400')}>{row.topic.trim() || 'No topic'}</span>
          <span className={cn('shrink-0 text-base font-medium tabular-nums', income ? 'text-money-in' : 'text-money-out')}>
            {row.type && (income ? '+' : '−')}
            {satang !== null ? formatSatang(satang) : row.amount || '—'}
          </span>
        </span>
        <span className="flex w-full items-center justify-between gap-3 text-sm text-neutral-500">
          <span className="min-w-0">
            {category ? (
              <CategoryTag category={category} />
            ) : row.warning ? (
              <span className="flex items-center gap-1 text-amber-700">
                <TriangleAlert aria-hidden className="size-3.5" /> Pick a category
              </span>
            ) : (
              <span className="text-neutral-400">No category</span>
            )}
          </span>
          <span className="shrink-0">{row.date ? dateFmt.format(parseDayKey(row.date)) : 'No date'}</span>
        </span>
        {/* what the AI read besides the topic (the items of a receipt, a reference); the popup shows all of it */}
        {row.detail.trim() && <span className="line-clamp-2 whitespace-pre-line break-words text-sm text-neutral-600">{row.detail.trim()}</span>}
        {problem && <span className="text-sm text-red-600">{problem}</span>}
      </button>
    </li>
  )
}
