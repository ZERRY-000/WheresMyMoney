import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { createCategory, updateCategory } from '@/api'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { AuthButton, UnderlineInput } from '@/features/auth/AuthInputs'
import { CATEGORY_COLOR_NAMES, CATEGORY_COLORS, type CategoryColor } from '@/lib/colors'
import { cn } from '@/lib/utils'
import type { Category, TxType } from '@/types'

import { CategoryTag } from './CategoryChip'

// Figma: create-category-popup (22:430). Opened by the "+" at the end of a CategoryBar row,
// so the type starts as that row's. `type` null = closed. `onCreated` gets the new category
// (the phone form picks it right away).
export function CreateCategoryDialog({
  type,
  onClose,
  onCreated,
}: {
  type: TxType | null
  onClose: () => void
  onCreated?: (c: Category) => void
}) {
  return (
    <CategoryDialog open={type !== null} onClose={onClose}>
      {type && <CategoryForm initialType={type} onCreated={onCreated} onDone={onClose} />}
    </CategoryDialog>
  )
}

// The same popup for a chip clicked in the category bar's edit mode: rename and recolour
// in place, so the category's transactions keep it (delete + recreate would clear them).
// `category` null = closed.
export function EditCategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  return (
    <CategoryDialog open={category !== null} onClose={onClose}>
      {category && <CategoryForm initialType={category.type} editing={category} onDone={onClose} />}
    </CategoryDialog>
  )
}

function CategoryDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="max-w-[720px] border-2 border-black">
        {/* Radix unmounts the content on close, so each open starts with a fresh form. */}
        {children}
      </DialogContent>
    </Dialog>
  )
}

/**
 * The create / edit form, inside any Dialog. Import's Match categories popup shows it as its
 * second page: `onBack` adds a Back button and `initialName` fills in the name.
 */
export function CategoryForm({
  initialType,
  initialName = '',
  editing,
  onCreated,
  onDone,
  onBack,
}: {
  initialType: TxType
  initialName?: string
  editing?: Category
  onCreated?: (c: Category) => void
  onDone: () => void
  onBack?: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(editing?.name ?? initialName)
  const [type, setType] = useState<TxType>(initialType)
  const [color, setColor] = useState<CategoryColor>(editing?.color ?? CATEGORY_COLOR_NAMES[0])

  const save = useMutation({
    mutationFn: (input: { name: string; type: TxType; color: CategoryColor }) =>
      editing ? updateCategory(editing.id, input) : createCategory(input),
    onSuccess: (c) => {
      // In the list now, so a caller can pick it before the refetch below lands.
      if (!editing) queryClient.setQueryData<Category[]>(['categories'], (old) => old && [...old, c])
      // Grids and tables look names up in this query by id, so this is the only refresh needed.
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(editing ? `Saved "${c.name}"` : `Created "${c.name}"`)
      if (!editing) onCreated?.(c)
      onDone()
    },
  })

  const trimmed = name.trim()
  const unchanged = editing !== undefined && trimmed === editing.name && color === editing.color
  const canSubmit = trimmed !== '' && !unchanged && !save.isPending

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (canSubmit) save.mutate({ name: trimmed, type, color })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-[51px] sm:pb-[35px] sm:pt-[27px]">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="-mb-2 inline-flex select-none items-center gap-1 text-sm text-neutral-600 underline-offset-2 hover:text-black hover:underline focus-visible:outline-2 focus-visible:outline-black"
        >
          <ChevronLeft className="size-4" /> Back
        </button>
      )}
      {/* Figma draws the lime copy as a second text layer 3px right and down. */}
      <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
        {editing ? 'Edit category' : 'Category'}
      </DialogTitle>

      <CategoryTag size="md" category={{ name: trimmed || 'Name', color }} className="max-w-full" />

      <div className="w-full max-w-[484px]">
        <UnderlineInput
          name="name"
          placeholder="Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            save.reset()
          }}
          maxLength={100}
          autoComplete="off"
          autoFocus
          required
        />
        {save.error && (
          <p role="alert" className="mt-1 text-sm text-red-600">
            {save.error.message}
          </p>
        )}
      </div>

      {/* Figma: Selected (22:422). Native select for keyboard and mobile; the chevron is drawn over it.
          Shown but locked when editing: the backend ignores a new type. The title sits on the
          label because a disabled select gets no hover. */}
      <label className="relative" title={editing ? "A category's type can't change" : undefined}>
        <span className="sr-only">Type</span>
        <select
          value={type}
          disabled={editing !== undefined}
          onChange={(e) => {
            setType(e.target.value as TxType)
            save.reset()
          }}
          className="h-[42px] w-[256px] max-w-full cursor-pointer appearance-none border-2 border-black bg-white pl-4 pr-10 text-base text-black shadow-[4px_4px_0_0_var(--color-lime)] outline-none focus-visible:ring-2 focus-visible:ring-lime-text focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        <ChevronDown
          aria-hidden
          strokeWidth={2.5}
          className={cn('pointer-events-none absolute right-3 top-1/2 size-6 -translate-y-1/2', editing && 'opacity-50')}
        />
      </label>
      {editing && <p className="-mt-2 text-xs text-neutral-500">The type can't be changed.</p>}

      {/* Native radios give arrow-key moves between colours. Picked = 4px lime outside the black stroke. */}
      <fieldset className="grid grid-cols-6 gap-x-3 gap-y-2">
        <legend className="sr-only">Color</legend>
        {CATEGORY_COLOR_NAMES.map((c) => (
          <label key={c} className="cursor-pointer">
            <input
              type="radio"
              name="color"
              value={c}
              checked={color === c}
              onChange={() => {
                setColor(c)
                save.reset()
              }}
              aria-label={c}
              className="peer sr-only"
            />
            <span
              aria-hidden
              style={{ backgroundColor: CATEGORY_COLORS[c].main }}
              className="block size-9 border-[6px] border-black ring-lime transition-shadow peer-checked:ring-[4px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[5px] peer-focus-visible:outline-black"
            />
          </label>
        ))}
      </fieldset>

      <AuthButton type="submit" disabled={!canSubmit} className="disabled:cursor-not-allowed disabled:opacity-50">
        {editing ? 'Save' : 'Create'}
      </AuthButton>
    </form>
  )
}
