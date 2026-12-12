import { useMutation, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { exportTransactions, listCategories, listNotebooks } from '@/api'
import { BottomNav } from '@/components/BottomNav'
import { Navbar } from '@/components/Navbar'
import { DateBar } from '@/features/dashboard/DateBar'
import { MobileNotebookList } from '@/features/dashboard/MobileNotebookList'
import { NotebookTable } from '@/features/dashboard/NotebookTable'
import { ViewBar, type DashboardView, type ExportFormat } from '@/features/dashboard/ViewBar'
import { CategoryBar } from '@/features/management/CategoryBar'
import { NotebookSidebar } from '@/features/management/NotebookSidebar'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import { dayRangeToFilter, isDayKey, sortRange, todayKey, type DayRange } from '@/lib/date'
import type { TransactionFilter } from '@/types'

// Recharts is big; it loads only when the Graph view opens.
const GraphView = lazy(() => import('@/features/dashboard/GraphView'))

// Figma: Dashboard (10:135). Toggle notebooks on the left and categories on top, pick the
// days in the Date bar, and the View bar switches what the middle shows. Everything picked
// is in the URL (?nb=&nb=&cat=&from=&to=&view=), so a reload or a shared link keeps it.
export function DashboardPage() {
  const isDesktop = useIsDesktop()
  const notebooks = useQuery({ queryKey: ['notebooks'], queryFn: listNotebooks })
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories })
  const [params, setParams] = useSearchParams()

  // Ids that no longer exist (a deleted notebook, an old link) are ignored.
  const known = (name: 'nb' | 'cat', list: { id: string }[] | undefined) =>
    params.getAll(name).filter((id) => list?.some((x) => x.id === id))
  const notebookIds = known('nb', notebooks.data)
  const categoryIds = known('cat', categories.data)

  const from = params.get('from')
  const to = params.get('to')
  const today = todayKey()
  const range: DayRange = isDayKey(from) && isDayKey(to) ? sortRange(from, to) : { from: today, to: today }
  const view: DashboardView = params.get('view') === 'graph' ? 'graph' : 'notebook'

  function update(change: (p: URLSearchParams) => void) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        change(next)
        return next
      },
      { replace: true },
    )
  }

  function toggle(name: 'nb' | 'cat', id: string) {
    update((p) => {
      const ids = p.getAll(name)
      p.delete(name)
      for (const x of ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]) p.append(name, x)
    })
  }

  // Sorted, so picking A then B and B then A share one cache entry.
  const filter: TransactionFilter = {
    notebookIds: [...notebookIds].sort(),
    categoryIds: [...categoryIds].sort(),
    ...dayRangeToFilter(range),
  }

  // The same filter NotebookTable reads, so the file holds exactly the rows on screen.
  // App.tsx's MutationCache only sends a 401 to /login and shows nothing, so this is the
  // one toast.
  const exporter = useMutation({
    mutationFn: (format: ExportFormat) => exportTransactions(filter, format),
    onError: (err) => toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`),
  })

  let body: ReactNode
  if (notebookIds.length === 0)
    body = <Placeholder>{notebooks.isPending ? 'Loading…' : 'Pick one or more notebooks.'}</Placeholder>
  else if (view === 'graph')
    body = (
      <Suspense fallback={<Placeholder>Loading…</Placeholder>}>
        <GraphView filter={filter} range={range} />
      </Suspense>
    )
  else if (!isDesktop) body = <MobileNotebookList filter={filter} notebooks={notebooks.data ?? []} categories={categories.data ?? []} />
  else body = <NotebookTable filter={filter} notebooks={notebooks.data ?? []} categories={categories.data ?? []} />

  return (
    <div className="flex h-svh flex-col bg-white">
      <Navbar variant="member" />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <NotebookSidebar
          multiple
          notebooks={notebooks.data ?? []}
          selectedIds={notebookIds}
          onSelect={(id) => toggle('nb', id)}
          // known() already ignores a deleted id; this keeps it out of the URL too.
          onDeleted={(nb) =>
            update((p) => {
              const ids = p.getAll('nb').filter((id) => id !== nb.id)
              p.delete('nb')
              for (const id of ids) p.append('nb', id)
            })
          }
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <CategoryBar
            categories={categories.data ?? []}
            selectedIds={categoryIds}
            onPick={(c) => toggle('cat', c.id)}
            onClear={() => update((p) => p.delete('cat'))}
          />
          <section className="flex min-h-0 flex-1 flex-col">{body}</section>
          <DateBar
            value={range}
            onChange={(r) =>
              update((p) => {
                p.set('from', r.from)
                p.set('to', r.to)
              })
            }
          />
          <ViewBar
            value={view}
            onChange={(v) => update((p) => p.set('view', v))}
            onExport={(format) => exporter.mutate(format)}
            exporting={exporter.isPending ? exporter.variables : null}
            canExport={notebookIds.length > 0}
          />
        </main>
      </div>
      <BottomNav />
    </div>
  )
}

function Placeholder({ children }: { children: ReactNode }) {
  return <p className="flex flex-1 items-center justify-center p-8 text-center text-neutral-400">{children}</p>
}
