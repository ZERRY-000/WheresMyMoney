import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { CategoryTag } from '@/features/management/CategoryChip'
import { dateFmt, timeFmt } from '@/lib/date'
import { formatSatang } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Category, Notebook, Transaction } from '@/types'

// Phones: one transaction as a row in a list (Management and the Dashboard). A tap opens it
// to show the rest: type and time, the notebook (Dashboard), the detail, and `actions`
// (Management's Edit and Delete).
export function TransactionCard({
  tx,
  category,
  notebook,
  expanded,
  onToggle,
  actions,
}: {
  tx: Transaction
  category?: Category
  notebook?: Notebook
  expanded: boolean
  onToggle: () => void
  actions?: ReactNode
}) {
  const at = new Date(tx.occurred_at)
  const income = tx.type === 'income'
  const detailId = `tx-${tx.id}-more`
  return (
    <li data-tx-id={tx.id} className={cn('border-b border-neutral-200', expanded && 'bg-shelf')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={detailId}
        className="flex w-full flex-col gap-1.5 px-4 py-3 text-left"
      >
        <span className="flex w-full items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-base text-black">{tx.topic}</span>
          <span className={cn('shrink-0 text-base font-medium tabular-nums', income ? 'text-money-in' : 'text-money-out')}>
            {income ? '+' : '−'}
            {formatSatang(tx.amount)}
          </span>
        </span>
        <span className="flex w-full items-center justify-between gap-3 text-sm text-neutral-500">
          <span className="min-w-0">
            {category ? <CategoryTag category={category} /> : <span className="text-neutral-400">No category</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {dateFmt.format(at)}
            <ChevronDown aria-hidden className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
          </span>
        </span>
      </button>
      {expanded && (
        <div id={detailId} className="flex flex-col gap-2 px-4 pb-4 text-sm">
          <p className="text-neutral-500">
            <span className={income ? 'text-money-in' : 'text-money-out'}>{tx.type}</span> · {timeFmt.format(at)}
            {notebook && <> · {notebook.name}</>}
          </p>
          <p className={cn('whitespace-pre-wrap break-words', tx.detail ? 'text-black' : 'text-neutral-400')}>
            {tx.detail || 'No detail'}
          </p>
          {actions && <div className="mt-1 flex justify-end gap-2">{actions}</div>}
        </div>
      )}
    </li>
  )
}
