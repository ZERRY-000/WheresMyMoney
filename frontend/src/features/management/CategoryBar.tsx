import type { Category, TxType } from '@/types'

import { CategoryChip } from './CategoryChip'

// Figma: category-bar (1:313). One row per type. On Management a click puts the category
// into the grid row being edited; on the Dashboard it toggles a filter. The parent decides.
export function CategoryBar({
  categories,
  selectedIds,
  onPick,
  onClear,
}: {
  categories: Category[]
  selectedIds: string[]
  onPick: (c: Category) => void
  /** Shows a "Clear" button while something is selected. */
  onClear?: () => void
}) {
  const rows: [TxType, string][] = [
    ['expense', 'Expense'],
    ['income', 'Income'],
  ]
  return (
    <div className="flex shrink-0 select-none flex-col items-start gap-2 bg-shelf px-4 py-4 sm:flex-row sm:items-center sm:gap-6 lg:min-h-[120px] lg:gap-9 lg:pl-[34px]">
      <div className="flex items-baseline gap-3 sm:flex-col sm:gap-0.5">
        <h2 className="text-base font-medium text-black">Category</h2>
        {onClear && selectedIds.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs text-neutral-500 underline underline-offset-2 hover:text-black"
          >
            Clear ({selectedIds.length})
          </button>
        )}
      </div>
      <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto">
        {rows.map(([type, label]) => (
          <div key={type} className="flex items-center gap-3">
            <span className="w-12 shrink-0 text-[11px] text-neutral-500">{label}</span>
            <div className="flex min-w-0 gap-[13px] overflow-x-auto py-0.5 pr-1">
              {categories
                .filter((c) => c.type === type)
                .map((c) => (
                  <CategoryChip
                    key={c.id}
                    category={c}
                    selected={selectedIds.includes(c.id)}
                    // Keep focus in the grid cell, so typing can continue right after a click.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onPick(c)}
                  />
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
