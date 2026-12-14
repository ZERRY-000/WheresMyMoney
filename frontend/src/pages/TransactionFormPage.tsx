import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { ChevronLeft, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { ApiError, listCategories, listNotebooks, saveChanges } from '@/api'
import { fromTransaction, isUnchanged, newRow, rowIssues, toInput, toUpdateInput, type DraftRow } from '@/features/management/draftRows'
import { TransactionFields } from '@/features/transactions/TransactionFields'
import type { Transaction, TransactionPage } from '@/types'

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
        <TransactionFields
          row={row}
          onChange={set}
          categories={categories.data ?? []}
          errors={tried ? issues : {}}
        />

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
    </div>
  )
}
