import { Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import { dateFmt } from '@/lib/date'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Notebook, TransactionInput } from '@/types'

import { CategoryTag } from './CategoryChip'
import { toInput, toUpdateInput } from './draftRows'
import { MAX_CHANGES, type Pending } from './savedChanges'

// The popup that lists what Save will send, as a table: new rows, edited rows (each
// changed cell as old → new) and deleted rows. "save" comes from the Save bar; "leave"
// comes from trying to leave the page with unsaved changes.
export function ChangesDialog({
  open,
  mode,
  pending,
  notebooks,
  categories,
  busy,
  onSave,
  onStay,
  onDiscard,
}: {
  open: boolean
  mode: 'save' | 'leave'
  pending: Pending
  notebooks: Notebook[]
  categories: Category[]
  busy: boolean
  onSave: () => void
  /** Cancel (save mode) or Stay (leave mode). */
  onStay: () => void
  /** Leave mode only: drop every change and go. */
  onDiscard?: () => void
}) {
  const nbName = new Map(notebooks.map((n) => [n.id, n.name]))
  const catById = new Map(categories.map((c) => [c.id, c]))
  const rows: { kind: 'new' | 'edited' | 'deleted'; key: string; notebookId: string; old?: TransactionInput; now: TransactionInput }[] = [
    ...pending.creates.map((c) => ({ kind: 'new' as const, key: c.row.key, notebookId: c.notebookId, now: toInput(c.row) })),
    ...pending.updates.map((e) => ({ kind: 'edited' as const, key: e.tx.id, notebookId: e.notebookId, old: e.tx, now: toUpdateInput(e) })),
    ...pending.deletes.map((d) => ({ kind: 'deleted' as const, key: d.tx.id, notebookId: d.notebookId, now: d.tx })),
  ]
  const canSave = pending.total > 0 && pending.total <= MAX_CHANGES

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onStay()}>
      <DialogContent className="max-w-[min(1000px,calc(100%-32px))] border-2 border-black">
        <div className="flex flex-col gap-4 px-6 pb-8 pt-6 sm:px-10">
          <DialogTitle className="select-none pr-10 text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
            {mode === 'save' ? 'Save changes' : 'Unsaved changes'}
          </DialogTitle>
          <DialogDescription className="text-base text-black">
            {mode === 'leave' && 'You have changes that are not saved yet. '}
            {summary(pending)}
            {pending.notReady > 0 && (
              <span className="mt-1 block text-red-600">
                {pending.notReady} row{pending.notReady > 1 ? 's' : ''} with a problem (red in the grid) won&apos;t be sent
                {mode === 'leave' ? ' and will be lost.' : '.'}
              </span>
            )}
            {pending.total > MAX_CHANGES && <span className="mt-1 block text-red-600">At most {MAX_CHANGES} changes per save: remove some and save in parts.</span>}
          </DialogDescription>

          {rows.length > 0 && (
            <div className="max-h-[50vh] overflow-auto border border-neutral-300">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead className="sticky top-0 bg-neutral-100 text-left text-neutral-600">
                  <tr>
                    {['', 'Notebook', 'Date', 'Type', 'Category', 'Topic', 'Detail', 'Amount (฿)'].map((h, i) => (
                      <th key={i} className={cn('h-8 border-b border-neutral-300 px-2 font-medium', i === 7 && 'text-right')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const cat = (i: TransactionInput) => {
                      const c = i.category_id ? catById.get(i.category_id) : undefined
                      return c ? <CategoryTag category={c} /> : <span className="text-neutral-400">—</span>
                    }
                    const amount = (i: TransactionInput) => `${i.type === 'income' ? '+' : '−'}${formatSatang(i.amount)}`
                    const cell = (get: (i: TransactionInput) => ReactNode, same: (a: TransactionInput, b: TransactionInput) => boolean) =>
                      r.old && !same(r.old, r.now) ? <Diff old={get(r.old)} now={get(r.now)} /> : get(r.now)
                    return (
                      <tr key={r.key} className={cn('border-b border-neutral-200 align-top', r.kind === 'deleted' && 'text-neutral-400 line-through')}>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          <Badge kind={r.kind} />
                        </td>
                        <td className="max-w-[140px] truncate px-2 py-1.5">{nbName.get(r.notebookId) ?? '—'}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {cell((i) => dateFmt.format(new Date(i.occurred_at)), (a, b) => sameDay(a.occurred_at, b.occurred_at))}
                        </td>
                        <td className="px-2 py-1.5">{cell((i) => i.type, (a, b) => a.type === b.type)}</td>
                        <td className="px-2 py-1.5">{cell(cat, (a, b) => a.category_id === b.category_id)}</td>
                        <td className="max-w-[200px] break-words px-2 py-1.5">{cell((i) => i.topic, (a, b) => a.topic === b.topic)}</td>
                        <td className="max-w-[200px] break-words px-2 py-1.5 text-neutral-500">
                          {cell((i) => i.detail ?? '', (a, b) => (a.detail ?? '') === (b.detail ?? ''))}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                          {cell(amount, (a, b) => a.amount === b.amount && a.type === b.type)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-2 flex flex-wrap gap-4">
            {/* Focus starts on the safe choice, so Enter right after opening doesn't save or drop anything. */}
            <OutlineButton autoFocus onClick={onStay} disabled={busy}>
              {mode === 'save' ? 'Cancel' : 'Stay'}
            </OutlineButton>
            {mode === 'leave' && onDiscard && (
              <OutlineButton onClick={onDiscard} disabled={busy} className="border-red-600 text-red-600">
                Discard
              </OutlineButton>
            )}
            <AuthButton
              type="button"
              onClick={onSave}
              disabled={!canSave || busy}
              className="inline-flex w-auto min-w-[140px] items-center justify-center gap-2 px-5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <Loader2 className="size-5 animate-spin" />}
              {mode === 'save' ? 'Save' : 'Save and leave'}
            </AuthButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function summary(p: Pending): string {
  const parts = [
    p.creates.length && `${p.creates.length} new`,
    p.updates.length && `${p.updates.length} edited`,
    p.deletes.length && `${p.deletes.length} deleted`,
  ].filter(Boolean)
  return parts.length ? `${parts.join(' · ')}. Nothing is saved unless all of it is.` : 'Nothing ready to save.'
}

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()

function Diff({ old, now }: { old: ReactNode; now: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="text-neutral-400 line-through">{old}</span>
      <span aria-hidden className="text-neutral-400">
        →
      </span>
      <span className="bg-amber-100 px-0.5 font-medium">{now}</span>
    </span>
  )
}

function Badge({ kind }: { kind: 'new' | 'edited' | 'deleted' }) {
  const style = { new: 'bg-mint text-black', edited: 'bg-amber-100 text-amber-900', deleted: 'bg-red-100 text-red-700' }[kind]
  return <span className={cn('inline-block rounded-sm px-1.5 py-0.5 text-xs no-underline', style)}>{kind}</span>
}

export function OutlineButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'mt-1 h-[54px] min-w-[140px] select-none border-2 border-black bg-white px-5 text-2xl text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:opacity-40',
        className,
      )}
    />
  )
}
