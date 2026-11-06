import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { createCategory } from '@/api'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { AuthButton, UnderlineInput } from '@/features/auth/AuthInputs'
import { CATEGORY_COLOR_NAMES, CATEGORY_COLORS, type CategoryColor } from '@/lib/colors'
import type { TxType } from '@/types'

import { CategoryTag } from './CategoryChip'

// Figma: create-category-popup (22:430). Opened by the "+" at the end of a CategoryBar row,
// so the type starts as that row's. `type` null = closed.
export function CreateCategoryDialog({ type, onClose }: { type: TxType | null; onClose: () => void }) {
  return (
    <Dialog open={type !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="max-w-[720px] border-2 border-black">
        {/* Radix unmounts the content on close, so each open starts with an empty form. */}
        {type && <CategoryForm initialType={type} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function CategoryForm({ initialType, onDone }: { initialType: TxType; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [type, setType] = useState<TxType>(initialType)
  const [color, setColor] = useState<CategoryColor>(CATEGORY_COLOR_NAMES[0])

  const create = useMutation({
    mutationFn: createCategory,
    onSuccess: (c) => {
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(`Created "${c.name}"`)
      onDone()
    },
  })

  const trimmed = name.trim()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (trimmed && !create.isPending) create.mutate({ name: trimmed, type, color })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-[51px] sm:pb-[35px] sm:pt-[27px]">
      {/* Figma draws the lime copy as a second text layer 3px right and down. */}
      <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
        Category
      </DialogTitle>

      <CategoryTag size="md" category={{ name: trimmed || 'Name', color }} className="max-w-full" />

      <div className="w-full max-w-[484px]">
        <UnderlineInput
          name="name"
          placeholder="Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            create.reset()
          }}
          maxLength={100}
          autoComplete="off"
          autoFocus
          required
        />
        {create.error && (
          <p role="alert" className="mt-1 text-sm text-red-600">
            {create.error.message}
          </p>
        )}
      </div>

      {/* Figma: Selected (22:422). Native select for keyboard and mobile; the chevron is drawn over it. */}
      <label className="relative">
        <span className="sr-only">Type</span>
        <select
          value={type}
          onChange={(e) => {
            setType(e.target.value as TxType)
            create.reset()
          }}
          className="h-[42px] w-[256px] max-w-full cursor-pointer appearance-none border-2 border-black bg-white pl-4 pr-10 text-base text-black shadow-[4px_4px_0_0_var(--color-lime)] outline-none focus-visible:ring-2 focus-visible:ring-lime-text focus-visible:ring-offset-2"
        >
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        <ChevronDown
          aria-hidden
          strokeWidth={2.5}
          className="pointer-events-none absolute right-3 top-1/2 size-6 -translate-y-1/2"
        />
      </label>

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
              onChange={() => setColor(c)}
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

      <AuthButton type="submit" disabled={!trimmed || create.isPending} className="disabled:cursor-not-allowed disabled:opacity-50">
        Create
      </AuthButton>
    </form>
  )
}
