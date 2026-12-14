import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { CategoryChip } from '@/features/management/CategoryChip'
import { CreateCategoryDialog } from '@/features/management/CreateCategoryDialog'
import type { DraftRow, Field } from '@/features/management/draftRows'
import { cn } from '@/lib/utils'
import type { Category, TxType } from '@/types'

const TYPES: [TxType, string][] = [
  ['expense', 'Expense'],
  ['income', 'Income'],
]

// 16px text, so iOS doesn't zoom in on focus.
const box =
  'h-11 w-full border-2 border-black bg-white px-3 text-base text-black outline-none placeholder:text-placeholder focus-visible:shadow-[4px_4px_0_0_var(--color-lime)] aria-invalid:border-red-600'

/**
 * Phones: the fields of one transaction (type, category, topic, amount, date, detail), as on
 * the form page (/management/new) and in the popup of a new row (Read with AI). `errors` are
 * the messages to show now, by field (rowIssues, once the user tried to save).
 */
export function TransactionFields({
  row,
  onChange,
  categories,
  errors,
  idPrefix = 'tx',
}: {
  row: DraftRow
  onChange: (patch: Partial<DraftRow>) => void
  categories: Category[]
  errors: Partial<Record<Field, string>>
  idPrefix?: string
}) {
  const [createType, setCreateType] = useState<TxType | null>(null)
  const byId = new Map(categories.map((c) => [c.id, c]))
  const chips = categories.filter((c) => c.type === row.type)
  const id = (f: string) => `${idPrefix}-${f}`

  return (
    <>
      <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 border-2 border-black">
        {TYPES.map(([type, label]) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={row.type === type}
            onClick={() =>
              // a category of the other type no longer fits
              onChange({ type, categoryId: row.categoryId && byId.get(row.categoryId)?.type !== type ? null : row.categoryId })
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
      {errors.type && <p className="-mt-3 text-sm text-red-600">{errors.type}</p>}

      <FieldBox label="Category" hint="optional" error={errors.category}>
        <div role="group" aria-label="Category" className="flex flex-wrap gap-2.5">
          {chips.map((c) => (
            <CategoryChip
              key={c.id}
              category={c}
              selected={row.categoryId === c.id}
              onClick={() => onChange({ categoryId: row.categoryId === c.id ? null : c.id })}
              className="h-8 text-sm"
            />
          ))}
          {/* same dashed "+" as CategoryBar; the new category is picked once created */}
          <button
            type="button"
            aria-label={`New ${row.type || 'expense'} category`}
            title={`New ${row.type || 'expense'} category`}
            onClick={() => setCreateType(row.type || 'expense')}
            className="inline-flex h-8 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-400 text-neutral-500 transition-colors hover:border-black hover:text-black focus-visible:outline-2 focus-visible:outline-black"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </FieldBox>

      <FieldBox label="Topic" htmlFor={id('topic')} error={errors.topic}>
        <input
          id={id('topic')}
          aria-invalid={!!errors.topic}
          value={row.topic}
          onChange={(e) => onChange({ topic: e.target.value })}
          maxLength={100}
          autoComplete="off"
          className={box}
        />
      </FieldBox>

      <FieldBox label="Amount (฿)" htmlFor={id('amount')} error={errors.amount}>
        <input
          id={id('amount')}
          aria-invalid={!!errors.amount}
          inputMode="decimal"
          value={row.amount}
          onChange={(e) => onChange({ amount: e.target.value })}
          placeholder="0.00"
          autoComplete="off"
          className={cn(box, 'tabular-nums')}
        />
      </FieldBox>

      <FieldBox label="Date" htmlFor={id('date')} error={errors.date}>
        <input
          id={id('date')}
          aria-invalid={!!errors.date}
          type="date"
          value={row.date}
          onChange={(e) => onChange({ date: e.target.value })}
          className={box}
        />
      </FieldBox>

      <FieldBox label="Detail" hint="optional" htmlFor={id('detail')} error={errors.detail}>
        <textarea
          id={id('detail')}
          aria-invalid={!!errors.detail}
          value={row.detail}
          onChange={(e) => onChange({ detail: e.target.value })}
          rows={3}
          maxLength={1000}
          className={cn(box, 'h-auto resize-none py-2')}
        />
      </FieldBox>

      <CreateCategoryDialog
        type={createType}
        onClose={() => setCreateType(null)}
        // the popup can switch the type, so follow the category's
        onCreated={(c) => onChange({ type: c.type, categoryId: c.id })}
      />
    </>
  )
}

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
