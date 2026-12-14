import { Trash2, TriangleAlert } from 'lucide-react'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import { TransactionFields } from '@/features/transactions/TransactionFields'
import type { Category } from '@/types'

import { rowIssues, type DraftRow } from './draftRows'

/**
 * Phones: one new row (read by AI) opened from the new-rows zone, with the fields of the form
 * page. Every change goes straight to the draft; nothing is saved until the zone's Save. The
 * problems show at once (the AI's rows count as touched), as in the desktop grid.
 */
export function DraftRowDialog({
  row,
  categories,
  onChange,
  onRemove,
  onClose,
}: {
  row: DraftRow | null // null: closed
  categories: Category[]
  onChange: (patch: Partial<DraftRow>) => void
  onRemove: () => void
  onClose: () => void
}) {
  const byId = new Map(categories.map((c) => [c.id, c]))
  return (
    <Dialog open={row !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[560px] border-2 border-black">
        {row && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              onClose()
            }}
            className="flex flex-col gap-5 px-5 pb-8 pt-6"
          >
            <DialogTitle className="select-none pr-10 text-[28px] leading-[36px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
              Check this row
            </DialogTitle>
            <DialogDescription className="-mt-3 text-sm text-neutral-600">Read by AI. Not saved yet.</DialogDescription>

            {(row.warning || row.serverError) && (
              <p role="alert" className="-mt-1 flex items-start gap-2 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="whitespace-pre-line">{row.serverError ?? row.warning}</span>
              </p>
            )}

            <TransactionFields row={row} onChange={onChange} categories={categories} errors={rowIssues(row, byId)} idPrefix="draft" />

            <div className="mt-1 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex h-11 items-center gap-1.5 border-2 border-red-600 bg-white px-4 text-base text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                <Trash2 aria-hidden className="size-4" /> Remove
              </button>
              <AuthButton type="submit" className="w-[120px]">
                Done
              </AuthButton>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
