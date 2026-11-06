import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { deleteNotebook, getTransactionSummary } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import type { Notebook } from '@/types'

// Opened by the trash in a sidebar row's rename field. Deleting is a soft delete with no
// restore yet, and it takes the notebook's transactions with it, so it asks first and says
// how much goes. `notebook` null = closed.
export function DeleteNotebookDialog({
  notebook,
  unsavedRows,
  onClose,
  onDeleted,
}: {
  notebook: Notebook | null
  unsavedRows: number
  onClose: () => void
  onDeleted?: (nb: Notebook) => void
}) {
  return (
    <Dialog open={notebook !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[480px] border-2 border-black">
        {/* Radix unmounts the content on close, so each open starts fresh. */}
        {notebook && <ConfirmDelete notebook={notebook} unsavedRows={unsavedRows} onClose={onClose} onDeleted={onDeleted} />}
      </DialogContent>
    </Dialog>
  )
}

function ConfirmDelete({
  notebook,
  unsavedRows,
  onClose,
  onDeleted,
}: {
  notebook: Notebook
  unsavedRows: number
  onClose: () => void
  onDeleted?: (nb: Notebook) => void
}) {
  const queryClient = useQueryClient()
  const filter = { notebookIds: [notebook.id] }
  const summary = useQuery({ queryKey: ['dashboard', 'summary', filter], queryFn: () => getTransactionSummary(filter) })

  const remove = useMutation({
    mutationFn: () => deleteNotebook(notebook.id),
    onSuccess: () => {
      queryClient.setQueryData<Notebook[]>(['notebooks'], (old) => old?.filter((n) => n.id !== notebook.id))
      void queryClient.invalidateQueries({ queryKey: ['notebooks'] })
      void queryClient.invalidateQueries({ queryKey: ['transactions', notebook.id] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Deleted "${notebook.name}"`)
      onDeleted?.(notebook)
      onClose()
    },
  })

  const count = summary.data?.count
  const what =
    count === undefined ? 'its transactions' : count === 0 ? 'no transactions' : `its ${count} transaction${count > 1 ? 's' : ''}`

  return (
    <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
      {/* Create-category title style, in light red. */}
      <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-red-200)]">
        Delete notebook
      </DialogTitle>

      <DialogDescription className="pr-8 text-base text-black">
        <span className="font-medium">"{notebook.name}"</span> and {what} will be deleted.
        {unsavedRows > 0 && (
          <span className="mt-1 block text-red-600">
            {unsavedRows} unsaved row{unsavedRows > 1 ? 's' : ''} will be lost.
          </span>
        )}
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
          // AuthButton's black, with its lime shadow (resting and pressed) swapped for light red.
          className="shadow-[6px_6px_0_0_var(--color-red-300)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black active:shadow-[3px_3px_0_0_var(--color-red-300)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Delete
        </AuthButton>
      </div>
    </div>
  )
}
