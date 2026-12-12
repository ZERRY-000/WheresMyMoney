import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { ChevronLeft, Loader2, Plus } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { ApiError, listCategories, listNotebooks, saveChanges } from '@/api'
import { CategoryChip } from '@/features/management/CategoryChip'
import { CreateCategoryDialog } from '@/features/management/CreateCategoryDialog'
import { fromTransaction, isUnchanged, newRow, rowIssues, toInput, toUpdateInput, type DraftRow, type Field } from '@/features/management/draftRows'
import { cn } from '@/lib/utils'
import type { Transaction, TransactionPage, TxType } from '@/types'

const TYPES: [TxType, string][] = [
  ['expense', 'Expense'],
  ['income', 'Income'],
]

/** The transaction from the lists already loaded (Management's cards). */
function findCached(queryClient: QueryClient, id: string): Transaction | undefined {
  for (const [, data] of queryClient.getQueriesData<InfiniteData<TransactionPage>>({ queryKey: ['transactions'] })) {
    const tx = data?.pages.flatMap((p) => p.items).find((t) => t.id === id)
    if (tx) return tx
  }
}

// Phones: /management/new?nb= adds a transaction to that notebook, /management/edit/:id
// changes one. Saved as soon as Save is pressed (one item through POST /transactions/changes),
// then back to the list. The checks are the grid's (rowIssues), shown once Save was tried.
export function TransactionFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  // Editing needs the row from the list; after a reload it isn't cached, so go back to the list.
  const [original] = useState(() => (id ? findCached(queryClient, id) : undefined))
  const notebookId = original?.notebook_id ?? params.get('nb')
  const missing = id ? !original : !notebookId
  const listUrl = notebookId ? `/management?nb=${notebookId}` : '/management'
  useEffect(() => {
    if (missing) navigate(listUrl, { replace: true })
  }, [missing, listUrl, navigate])

  const notebooks = useQuery({ queryKey: ['notebooks'], queryFn: listNotebooks })
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories })
  const byId = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data])
  const notebook = notebooks.data?.find((nb) => nb.id === notebookId)

  const [row, setRow] = useState<DraftRow>(() => (original ? fromTransaction(original).row : newRow({ type: 'expense' })))
  const [tried, setTried] = useState(false)
  const [createType, setCreateType] = useState<TxType | null>(null)
  const issues = rowIssues(row, byId)
  const set = (patch: Partial<DraftRow>) => setRow((r) => ({ ...r, ...patch }))

  // Back to where the form was opened from (the list), or to the list when opened directly.
  const leave = () => (location.key === 'default' ? navigate(listUrl, { replace: true }) : navigate(-1))

  const save = useMutation({
    mutationFn: () =>
      original
        ? saveChanges({ create: [], update: [{ id: original.id, ...toUpdateInput({ tx: original, row }) }], delete: [] })
        : saveChanges({ create: [{ ...toInput(row), notebook_id: notebookId! }], update: [], delete: [] }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(original ? 'Saved' : `Added "${row.topic.trim()}"`)
      leave()
    },
  })
  const saveError = save.error instanceof ApiError && save.error.itemErrors.length ? save.error.itemErrors[0].message : save.error?.message

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setTried(true)
    if (Object.keys(issues).length > 0) return
    if (original && isUnchanged({ tx: original, row })) return leave()
    save.mutate()
  }

  if (missing) return null
  const shown = (f: Field) => (tried ? issues[f] : undefined)
  const chips = (categories.data ?? []).filter((c) => c.type === row.type)

  return (
    <div className="flex min-h-svh flex-col bg-paper">
      <header className="sticky top-0 z-10 flex h-[50px] shrink-0 select-none items-center gap-1 bg-ink pl-1 pr-4">
        <button type="button" onClick={leave} aria-label="Back" className="flex size-11 items-center justify-center text-white">
          <ChevronLeft className="size-6" />
        </button>
        <h1 className="flex-1 truncate text-xl font-medium text-white">{original ? 'Edit transaction' : 'New transaction'}</h1>
      </header>
      <p className="select-none bg-forest px-5 py-2.5 text-sm font-medium text-white/80">{notebook?.name ?? ' '}</p>

      <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-5 px-4 pb-8 pt-5">
        <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 border-2 border-black">
          {TYPES.map(([type, label]) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={row.type === type}
              onClick={() =>
                // a category of the other type no longer fits
                set({ type, categoryId: row.categoryId && byId.get(row.categoryId)?.type !== type ? null : row.categoryId })
              }
              className={cn(
                'h-11 text-base transition-colors',
                row.type === type ? (type === 'income' ? 'bg-moss text-white' : 'bg-[#101010] text-white') : 'bg-white text-black',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <FieldBox label="Category" hint="optional" error={shown('category')}>
          <div role="group" aria-label="Category" className="flex flex-wrap gap-2.5">
            {chips.map((c) => (
              <CategoryChip
                key={c.id}
                category={c}
                selected={row.categoryId === c.id}
                onClick={() => set({ categoryId: row.categoryId === c.id ? null : c.id })}
                className="h-8 text-sm"
              />
            ))}
            {/* same dashed "+" as CategoryBar; the new category is picked once created */}
            <button
              type="button"
              aria-label={`New ${row.type} category`}
              title={`New ${row.type} category`}
              onClick={() => setCreateType(row.type || 'expense')}
              className="inline-flex h-8 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-400 text-neutral-500 transition-colors hover:border-black hover:text-black focus-visible:outline-2 focus-visible:outline-black"
            >
              <Plus className="size-4" />
            </button>
          </div>
        </FieldBox>

        <FieldBox label="Topic" htmlFor="tx-topic" error={shown('topic')}>
          <input id="tx-topic" aria-invalid={!!shown('topic')} value={row.topic} onChange={(e) => set({ topic: e.target.value })} maxLength={100} autoComplete="off" className={box} />
        </FieldBox>

        <FieldBox label="Amount (฿)" htmlFor="tx-amount" error={shown('amount')}>
          <input
            id="tx-amount"
            aria-invalid={!!shown('amount')}
            inputMode="decimal"
            value={row.amount}
            onChange={(e) => set({ amount: e.target.value })}
            placeholder="0.00"
            autoComplete="off"
            className={cn(box, 'tabular-nums')}
          />
        </FieldBox>

        <FieldBox label="Date" htmlFor="tx-date" error={shown('date')}>
          <input id="tx-date" aria-invalid={!!shown('date')} type="date" value={row.date} onChange={(e) => set({ date: e.target.value })} className={box} />
        </FieldBox>

        <FieldBox label="Detail" hint="optional" htmlFor="tx-detail" error={shown('detail')}>
          <textarea
            id="tx-detail"
            aria-invalid={!!shown('detail')}
            value={row.detail}
            onChange={(e) => set({ detail: e.target.value })}
            rows={3}
            maxLength={1000}
            className={cn(box, 'h-auto resize-none py-2')}
          />
        </FieldBox>

        {saveError && (
          <p role="alert" className="text-sm text-red-600">
            {saveError}
          </p>
        )}

        <button
          type="submit"
          disabled={save.isPending}
          className="mt-auto flex h-[54px] w-full select-none items-center justify-center gap-2 bg-[#101010] text-2xl text-white shadow-[6px_6px_0_0_var(--color-lime)] transition-transform active:translate-x-[3px] active:translate-y-[3px] active:shadow-[3px_3px_0_0_var(--color-lime)] disabled:cursor-wait disabled:opacity-60"
        >
          {save.isPending && <Loader2 aria-hidden className="size-5 animate-spin" />}
          Save
        </button>
      </form>
      <CreateCategoryDialog
        type={createType}
        onClose={() => setCreateType(null)}
        // the popup can switch the type, so follow the category's
        onCreated={(c) => set({ type: c.type, categoryId: c.id })}
      />
    </div>
  )
}

// 16px text, so iOS doesn't zoom in on focus.
const box =
  'h-11 w-full border-2 border-black bg-white px-3 text-base text-black outline-none placeholder:text-placeholder focus-visible:shadow-[4px_4px_0_0_var(--color-lime)] aria-invalid:border-red-600'

function FieldBox({
  label,
  hint,
  htmlFor,
  error,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  error?: string
  children: ReactNode
}) {
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="select-none text-sm text-neutral-600">
        {label} {hint && <span className="text-neutral-400">· {hint}</span>}
      </Label>
      {children}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
