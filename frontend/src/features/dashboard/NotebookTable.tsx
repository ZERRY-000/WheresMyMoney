import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useMemo, useRef, type ReactNode } from 'react'

import { getTransactionSummary, listTransactions } from '@/api'
import { CategoryTag } from '@/features/management/CategoryChip'
import { useLoadMore } from '@/hooks/useLoadMore'
import { dateFmt, timeFmt } from '@/lib/date'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Notebook, Transaction, TransactionFilter } from '@/types'

const COLS = 7 // date, notebook, type, category, topic, detail, amount

// The Dashboard's "Notebook" view: Management's grid, read-only, across the picked notebooks,
// with the Total row locked to the bottom. The total comes from /transactions/summary, so it
// covers every matching row, not just the pages loaded so far.
export function NotebookTable({
  filter,
  notebooks,
  categories,
}: {
  filter: TransactionFilter
  notebooks: Notebook[]
  categories: Category[]
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLTableRowElement>(null)
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const notebookById = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks])

  // Keep showing the old rows while a new filter loads, instead of flashing "Loading…".
  const list = useInfiniteQuery({
    queryKey: ['dashboard', 'transactions', filter],
    queryFn: ({ pageParam }) => listTransactions({ ...filter, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    placeholderData: keepPreviousData,
  })
  const summary = useQuery({
    queryKey: ['dashboard', 'summary', filter],
    queryFn: () => getTransactionSummary(filter),
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.pages.flatMap((p) => p.items) ?? []
  const { hasNextPage, isFetchingNextPage } = list
  useLoadMore(sentinelRef, scrollRef, list)

  const s = summary.data
  const stale = list.isPlaceholderData || summary.isPlaceholderData

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-white">
      <table className={cn('w-full min-w-[900px] border-collapse text-sm transition-opacity', stale && 'opacity-60')}>
        <colgroup>
          <col className="w-[150px]" />
          <col className="w-[150px]" />
          <col className="w-[90px]" />
          <col className="w-[190px]" />
          <col />
          <col />
          <col className="w-[140px]" />
        </colgroup>
        <thead className="sticky top-0 z-10 select-none bg-neutral-100">
          <tr>
            {['Date', 'Notebook', 'Type', 'Category', 'Topic', 'Detail', 'Amount (฿)'].map((h, i) => (
              <th
                key={h}
                className={cn(
                  'h-9 border border-neutral-300 px-2 text-left font-medium text-neutral-600',
                  i === COLS - 1 && 'text-right',
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((t) => (
            <Row
              key={t.id}
              tx={t}
              notebook={notebookById.get(t.notebook_id)}
              category={t.category_id ? categoryById.get(t.category_id) : undefined}
            />
          ))}
          {list.isPending && <MessageRow>Loading…</MessageRow>}
          {list.isError && <MessageRow>Could not load transactions.</MessageRow>}
          {list.isSuccess && rows.length === 0 && <MessageRow>No transactions in this range.</MessageRow>}
          {hasNextPage && (
            <tr ref={sentinelRef}>
              <td colSpan={COLS} className="py-3 text-center text-xs text-neutral-400">
                {isFetchingNextPage ? 'Loading more…' : ''}
              </td>
            </tr>
          )}
        </tbody>

        {/* Total, locked to the bottom. The top line is a shadow: collapsed borders don't stick. */}
        <tfoot className="select-none">
          <tr>
            <td colSpan={4} className={cn(foot, 'font-medium text-black')}>
              Total{' '}
              {s && (
                <span className="font-normal text-neutral-500">
                  · {s.count} row{s.count === 1 ? '' : 's'}
                </span>
              )}
            </td>
            <td colSpan={2} className={cn(foot, 'text-right text-neutral-500')}>
              {s && (
                <>
                  Income <span className="tabular-nums text-money-in">+{formatSatang(s.income)}</span>
                  <span className="mx-2 text-neutral-300">·</span>
                  Expense <span className="tabular-nums text-money-out">−{formatSatang(s.expense)}</span>
                </>
              )}
            </td>
            <td
              className={cn(
                foot,
                'text-right font-medium tabular-nums',
                s && (s.balance >= 0 ? 'text-money-in' : 'text-money-out'),
              )}
            >
              {s ? `${s.balance >= 0 ? '+' : '−'}${formatSatang(Math.abs(s.balance))}` : summary.isError ? '—' : '…'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

const foot = 'sticky bottom-0 z-10 h-10 bg-neutral-100 px-2 shadow-[inset_0_2px_0_0_#a3a3a3]'

function MessageRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td colSpan={COLS} className="py-6 text-center text-neutral-400">
        {children}
      </td>
    </tr>
  )
}

function Row({ tx, notebook, category }: { tx: Transaction; notebook?: Notebook; category?: Category }) {
  const at = new Date(tx.occurred_at)
  const td = 'h-9 border border-neutral-200 px-2'
  return (
    <tr className="text-neutral-700 hover:bg-neutral-50">
      <td className={cn(td, 'whitespace-nowrap')}>
        {dateFmt.format(at)} <span className="text-xs text-neutral-400">{timeFmt.format(at)}</span>
      </td>
      <td className={cn(td, 'max-w-0 truncate text-neutral-500')}>{notebook?.name ?? '—'}</td>
      <td className={cn(td, tx.type === 'income' ? 'text-money-in' : 'text-money-out')}>{tx.type}</td>
      <td className={td}>{category ? <CategoryTag category={category} /> : <span className="text-neutral-300">—</span>}</td>
      <td className={cn(td, 'max-w-0 truncate')}>{tx.topic}</td>
      <td className={cn(td, 'max-w-0 truncate text-neutral-500')}>{tx.detail}</td>
      <td className={cn(td, 'text-right tabular-nums', tx.type === 'income' ? 'text-money-in' : 'text-money-out')}>
        {tx.type === 'income' ? '+' : '−'}
        {formatSatang(tx.amount)}
      </td>
    </tr>
  )
}
