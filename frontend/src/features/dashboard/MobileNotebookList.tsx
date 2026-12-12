import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'

import { getTransactionSummary, listTransactions } from '@/api'
import { TransactionCard } from '@/features/transactions/TransactionCard'
import { useLoadMore } from '@/hooks/useLoadMore'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Notebook, TransactionFilter } from '@/types'

// The Dashboard's Notebook view on phones: NotebookTable's rows as read-only cards (a tap
// shows the detail and notebook), with the Total under the list. Same queries and keys as
// NotebookTable, so switching between the two layouts reuses the cache.
export function MobileNotebookList({
  filter,
  notebooks,
  categories,
}: {
  filter: TransactionFilter
  notebooks: Notebook[]
  categories: Category[]
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLLIElement>(null)
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const notebookById = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks])
  const [openId, setOpenId] = useState<string | null>(null)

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
  useLoadMore(sentinelRef, scrollRef, list)
  const s = summary.data
  const stale = list.isPlaceholderData || summary.isPlaceholderData

  return (
    <>
      <div ref={scrollRef} className={cn('min-h-0 flex-1 overflow-y-auto bg-white transition-opacity', stale && 'opacity-60')}>
        <ul aria-label="Transactions">
          {rows.map((tx) => (
            <TransactionCard
              key={tx.id}
              tx={tx}
              category={tx.category_id ? categoryById.get(tx.category_id) : undefined}
              notebook={notebookById.get(tx.notebook_id)}
              expanded={openId === tx.id}
              onToggle={() => setOpenId((cur) => (cur === tx.id ? null : tx.id))}
            />
          ))}
          {list.isPending && <Message>Loading…</Message>}
          {list.isError && <Message>Could not load transactions.</Message>}
          {list.isSuccess && rows.length === 0 && <Message>No transactions in this range.</Message>}
          {list.hasNextPage && (
            <li ref={sentinelRef} className="py-3 text-center text-xs text-neutral-400">
              {list.isFetchingNextPage ? 'Loading more…' : ''}
            </li>
          )}
        </ul>
      </div>

      {/* Total: every matching row, not just the cards loaded so far */}
      <div role="status" aria-label="Total" className="flex shrink-0 select-none flex-col gap-0.5 border-t-2 border-neutral-400 bg-neutral-100 px-4 py-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium text-black">
            Total{' '}
            {s && (
              <span className="font-normal text-neutral-500">
                · {s.count} row{s.count === 1 ? '' : 's'}
              </span>
            )}
          </span>
          <span className={cn('font-medium tabular-nums', s && (s.balance >= 0 ? 'text-green-700' : 'text-red-600'))}>
            {s ? `${s.balance >= 0 ? '+' : '−'}${formatSatang(Math.abs(s.balance))}` : summary.isError ? '—' : '…'}
          </span>
        </div>
        {s && (
          <div className="flex justify-end gap-3 text-xs text-neutral-500">
            <span>
              Income <span className="tabular-nums text-green-700">+{formatSatang(s.income)}</span>
            </span>
            <span>
              Expense <span className="tabular-nums text-neutral-900">−{formatSatang(s.expense)}</span>
            </span>
          </div>
        )}
      </div>
    </>
  )
}

function Message({ children }: { children: string }) {
  return <li className="px-4 py-8 text-center text-neutral-400">{children}</li>
}
