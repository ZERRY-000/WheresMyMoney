import { Check, Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'

import { cn } from '@/lib/utils'
import type { Category, TxType } from '@/types'

import { CategoryChip, CategoryTag } from './CategoryChip'
import { CreateCategoryDialog, EditCategoryDialog } from './CreateCategoryDialog'
import { DeleteCategoryDialog } from './DeleteCategoryDialog'

// Figma: category-bar (1:313). One row per type. On Management a click puts the category
// into the grid row being edited; on the Dashboard it toggles a filter. The parent decides.
// The "+" at the end of a row opens the create popup with that row's type, on both pages.
// "Edit" switches the chips to edit mode: a click opens the popup to rename or recolour, the
// × asks to delete. Import's Match categories popup passes `onAdd` (its "+" goes to a create
// page inside the popup) and `editable={false}`.
export function CategoryBar({
  categories,
  selectedIds,
  onPick,
  onClear,
  onAdd,
  editable = true,
  className,
  wrap = false,
}: {
  categories: Category[]
  selectedIds: string[]
  onPick: (c: Category) => void
  /** Shows a "Clear" button while something is selected. */
  onClear?: () => void
  /** Replaces the "+" popup: the parent shows its own create form for that type. */
  onAdd?: (type: TxType) => void
  /** false hides "Edit" (rename / delete). */
  editable?: boolean
  className?: string
  /** Chips wrap onto more lines instead of scrolling sideways (a narrow popup). */
  wrap?: boolean
}) {
  const [createType, setCreateType] = useState<TxType | null>(null)
  const [editing, setEditing] = useState(false)
  const [toEdit, setToEdit] = useState<Category | null>(null)
  const [toDelete, setToDelete] = useState<Category | null>(null)
  const rows: [TxType, string][] = [
    ['expense', 'Expense'],
    ['income', 'Income'],
  ]

  // Esc leaves edit mode, unless a popup is open (then Esc only closes the popup).
  const popupOpen = createType !== null || toEdit !== null || toDelete !== null
  useEffect(() => {
    if (!editing || popupOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setEditing(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, popupOpen])

  const link = 'inline-flex items-center gap-1 text-xs text-neutral-500 underline underline-offset-2 hover:text-black'
  return (
    <div
      className={cn(
        'flex shrink-0 select-none flex-col items-start gap-2 bg-shelf px-4 py-4 sm:flex-row sm:items-center sm:gap-6 lg:min-h-[120px] lg:gap-9 lg:pl-[34px]',
        className,
      )}
    >
      <div className="flex items-baseline gap-3 sm:flex-col sm:gap-0.5">
        <h2 className="text-base font-medium text-black">Category</h2>
        {!editing && onClear && selectedIds.length > 0 && (
          <button type="button" onClick={onClear} className={link}>
            Clear ({selectedIds.length})
          </button>
        )}
        {editable && (
          <button
            type="button"
            aria-pressed={editing}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setEditing((v) => !v)}
            className={link}
          >
            {editing ? <Check className="size-3" /> : <Pencil className="size-3" />}
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
        {editing && <span className="text-xs text-neutral-500">click to rename · × to delete</span>}
      </div>
      <div className={cn('flex w-full min-w-0 flex-col gap-1.5', !wrap && 'sm:w-auto')}>
        {rows.map(([type, label]) => (
          <div key={type} className="flex items-center gap-3">
            <span className="w-12 shrink-0 text-[11px] text-neutral-500">{label}</span>
            {/* The scroll box clips, so the 2px padding keeps the selected chip's ring whole; -ml-0.5 keeps the chips in place. */}
            <div className={cn('-ml-0.5 flex min-w-0 gap-[13px] py-0.5 pl-0.5 pr-1', wrap ? 'flex-wrap gap-y-1.5' : 'overflow-x-auto')}>
              {categories
                .filter((c) => c.type === type)
                .map((c) =>
                  editing ? (
                    <CategoryTag
                      key={c.id}
                      category={c}
                      size="md"
                      onClick={() => setToEdit(c)}
                      onDelete={() => setToDelete(c)}
                    />
                  ) : (
                    <CategoryChip
                      key={c.id}
                      category={c}
                      selected={selectedIds.includes(c.id)}
                      // Keep focus in the grid cell, so typing can continue right after a click.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onPick(c)}
                    />
                  ),
                )}
              <button
                type="button"
                aria-label={`New ${label.toLowerCase()} category`}
                title={`New ${label.toLowerCase()} category`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (onAdd ? onAdd(type) : setCreateType(type))}
                className="inline-flex h-6 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-400 text-neutral-500 transition-colors hover:border-black hover:text-black focus-visible:outline-2 focus-visible:outline-black"
              >
                <Plus className="size-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <CreateCategoryDialog type={createType} onClose={() => setCreateType(null)} />
      <EditCategoryDialog category={toEdit} onClose={() => setToEdit(null)} />
      <DeleteCategoryDialog category={toDelete} onClose={() => setToDelete(null)} />
    </div>
  )
}
