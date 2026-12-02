import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { deleteCategory, getTransactionSummary } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import type { Category } from '@/types'

import { CategoryTag } from './CategoryChip'

// Opened by the × on a chip in the category bar's edit mode. Same look as
// DeleteNotebookDialog. The backend keeps the category's transactions and clears their
// category, so the popup says how many lose it. `category` null = closed.
export function DeleteCategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  return (
    <Dialog open={category !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[480px] border-2 border-black">
        {/* Radix unmounts the content on close, so each open starts fresh. */}
        {category && <ConfirmDelete category={category} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function ConfirmDelete({ category, onClose }: { category: Category; onClose: () => void }) {
  const queryClient = useQueryClient()
  const filter = { categoryIds: [category.id] }
  const summary = useQuery({ queryKey: ['dashboard', 'summary', filter], queryFn: () => getTransactionSummary(filter) })

  const remove = useMutation({
    mutationFn: () => deleteCategory(category.id),
    onSuccess: () => {
      queryClient.setQueryData<Category[]>(['categories'], (old) => old?.filter((c) => c.id !== category.id))
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      // its rows are uncategorized now, in every notebook
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Deleted "${category.name}"`)
      onClose()
    },
  })

  const count = summary.data?.count
  const rows =
    count === undefined
      ? 'Its transactions stay, with no category.'
      : count === 0
        ? 'No transactions use it.'
        : `Its ${count} transaction${count > 1 ? 's' : ''} stay${count > 1 ? '' : 's'}, with no category.`

  return (
    <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
      <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-red-200)]">
        Delete category
      </DialogTitle>

      <CategoryTag category={category} size="md" />

      <DialogDescription className="pr-8 text-base text-black">
        This {category.type} category will be deleted. {rows}
        {count !== 0 && <span className="mt-1 block text-neutral-500">You can give them another category later.</span>}
      </DialogDescription>

      {remove.error && (
        <p role="alert" className="text-sm text-red-600">
          {remove.error.message}
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-4">
        {/* Focus starts on Cancel, so Enter right after opening doesn't delete. */}
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mt-1 h-[54px] w-[140px] select-none border-2 border-black bg-white text-2xl text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Cancel
        </button>
        <AuthButton
          type="button"
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
          className="shadow-[6px_6px_0_0_var(--color-red-300)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black active:shadow-[3px_3px_0_0_var(--color-red-300)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Delete
        </AuthButton>
      </div>
    </div>
  )
}
