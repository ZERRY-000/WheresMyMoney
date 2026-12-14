import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState, type Dispatch } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { listTransactions, saveChanges } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import { TransactionCard } from '@/features/transactions/TransactionCard'
import { useLoadMore } from '@/hooks/useLoadMore'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Transaction } from '@/types'

import type { DraftAction, DraftRow } from './draftRows'
import { ExtractDialog } from './ExtractButton'
import { MobileDraftZone } from './MobileDraftZone'

const action =
  'inline-flex h-9 items-center gap-1.5 border-2 border-black bg-white px-3 text-sm text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black'

// Management on phones: the notebook's transactions as cards, newest first. A card opens to
// Edit (the form page) or Delete; the + button adds one on the same page. Every change is
// saved right away (desktop's grid batches them behind its Save button instead), except the
// rows read by AI (the ✨ button): they wait in the new-rows zone on top until its Save.
export function MobileTransactionList({
  notebookId,
  categories,
  drafts,
  dispatch,
  saving,
  onSaveDrafts,
}: {
  notebookId: string
  categories: Category[]
  drafts: DraftRow[] // this notebook's unsaved rows (ManagementPage's draft state)
  dispatch: Dispatch<DraftAction>
  saving: boolean
  onSaveDrafts: (rows: DraftRow[]) => void
}) {
  const [reading, setReading] = useState(false) // the Read with AI popup is open
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLLIElement>(null)
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const [openId, setOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Transaction | null>(null)

  // Same key as TransactionGrid, so both share the cache (and the form page finds rows in it).
  const list = useInfiniteQuery({
    queryKey: ['transactions', notebookId],
    queryFn: ({ pageParam }) => listTransactions({ notebookIds: [notebookId], cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  })
  const rows = list.data?.pages.flatMap((p) => p.items) ?? []
  useLoadMore(sentinelRef, scrollRef, list)

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto bg-white">
      <MobileDraftZone notebookId={notebookId} rows={drafts} categories={categories} dispatch={dispatch} saving={saving} onSave={onSaveDrafts} />
      {/* pb-40 keeps the last card clear of the two floating buttons */}
      <ul aria-label="Transactions" className="pb-40">
        {rows.map((tx) => (
          <TransactionCard
            key={tx.id}
            tx={tx}
            category={tx.category_id ? byId.get(tx.category_id) : undefined}
            expanded={openId === tx.id}
            onToggle={() => setOpenId((cur) => (cur === tx.id ? null : tx.id))}
            actions={
              <>
                <Link to={`/management/edit/${tx.id}?nb=${notebookId}`} className={action}>
                  <Pencil aria-hidden className="size-4" /> Edit
                </Link>
                <button type="button" onClick={() => setDeleting(tx)} className={cn(action, 'border-red-600 text-red-600')}>
                  <Trash2 aria-hidden className="size-4" /> Delete
                </button>
              </>
            }
          />
        ))}
        {list.isPending && <Message>Loading…</Message>}
        {list.isError && <Message>Could not load transactions.</Message>}
        {list.isSuccess && rows.length === 0 && <Message>No transactions in this notebook yet. Add one with +.</Message>}
        {list.hasNextPage && (
          <li ref={sentinelRef} className="py-3 text-center text-xs text-neutral-400">
            {list.isFetchingNextPage ? 'Loading more…' : ''}
          </li>
        )}
      </ul>

      {/* Read with AI, stacked above + */}
      <button
        type="button"
        onClick={() => setReading(true)}
        aria-label="Read with AI"
        title="Read with AI: a note, a receipt or a slip"
        className="fixed bottom-[calc(140px+env(safe-area-inset-bottom))] right-4 z-40 flex size-14 items-center justify-center border-2 border-black bg-white text-black shadow-[5px_5px_0_0_var(--color-lime)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[3px_3px_0_0_var(--color-lime)]"
      >
        <Sparkles className="size-6" strokeWidth={2.25} />
      </button>
      <ExtractDialog open={reading} onOpenChange={setReading} notebookId={notebookId} dispatch={dispatch} />

      {/* above BottomNav (56px + the safe area), like SaveBar */}
      <Link
        to={`/management/new?nb=${notebookId}`}
        aria-label="New transaction"
        title="New transaction"
        className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-4 z-40 flex size-14 items-center justify-center bg-[#101010] text-white shadow-[5px_5px_0_0_var(--color-lime)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[3px_3px_0_0_var(--color-lime)]"
      >
        <Plus className="size-7" strokeWidth={2.5} />
      </Link>

      <DeleteTransactionDialog
        tx={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(tx) => setOpenId((cur) => (cur === tx.id ? null : cur))}
      />
    </div>
  )
}

function Message({ children }: { children: string }) {
  return <li className="px-4 py-8 text-center text-neutral-400">{children}</li>
}

// Same look as DeleteCategoryDialog. `tx` null = closed.
function DeleteTransactionDialog({
  tx,
  onClose,
  onDeleted,
}: {
  tx: Transaction | null
  onClose: () => void
  onDeleted: (tx: Transaction) => void
}) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: (t: Transaction) => saveChanges({ create: [], update: [], delete: [t.id] }),
    onSuccess: (_, t) => {
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Deleted "${t.topic}"`)
      onDeleted(t)
      onClose()
    },
  })

  return (
    <Dialog
      open={tx !== null}
      onOpenChange={(open) => {
        if (open) return
        remove.reset()
        onClose()
      }}
    >
      <DialogContent className="max-w-[480px] border-2 border-black">
        {tx && (
          <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6">
            <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-red-200)]">
              Delete
            </DialogTitle>
            <DialogDescription className="pr-8 text-base text-black">
              “{tx.topic}” ({tx.type === 'income' ? '+' : '−'}
              {formatSatang(tx.amount)}) will be deleted.
            </DialogDescription>
            {remove.error && (
              <p role="alert" className="text-sm text-red-600">
                {remove.error.message}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-4">
              {/* Focus starts on Cancel, so Enter right after opening doesn't delete. */}
              <button
                type="button"
                autoFocus
                onClick={onClose}
                className="mt-1 h-[54px] w-[140px] select-none border-2 border-black bg-white text-2xl text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                Cancel
              </button>
              <AuthButton
                type="button"
                onClick={() => remove.mutate(tx)}
                disabled={remove.isPending}
                className="shadow-[6px_6px_0_0_var(--color-red-300)] active:shadow-[3px_3px_0_0_var(--color-red-300)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Delete
              </AuthButton>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
