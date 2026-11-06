import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'

import { updateNotebook } from '@/api'
import type { Notebook } from '@/types'

import { NotebookNameInput } from './NotebookNameInput'

// Opened by the pencil on a sidebar row: the row turns into the name field with the
// current name selected, and a trash square at its end. An unchanged name closes it
// without a request; the trash drops whatever was typed and asks the parent to confirm.
export function RenameNotebookField({
  notebook,
  onDone,
  onDelete,
}: {
  notebook: Notebook
  onDone: () => void
  onDelete: () => void
}) {
  const queryClient = useQueryClient()
  // Set by the trash: the field closes for the popup, and a blur on the way out must not rename.
  const deleting = useRef(false)

  const rename = useMutation({
    mutationFn: (name: string) => updateNotebook(notebook.id, name),
    onSuccess: (nb) => {
      queryClient.setQueryData<Notebook[]>(['notebooks'], (old) => old?.map((n) => (n.id === nb.id ? nb : n)))
      void queryClient.invalidateQueries({ queryKey: ['notebooks'] })
      onDone()
    },
    onError: (err) => toast.error(`Couldn't rename notebook: ${err instanceof Error ? err.message : String(err)}`),
  })

  return (
    <NotebookNameInput
      initialName={notebook.name}
      selectOnFocus
      pending={rename.isPending}
      onCommit={(name) => {
        if (deleting.current) return
        if (name === notebook.name) onDone()
        else rename.mutate(name)
      }}
      onCancel={onDone}
      trailing={
        <button
          type="button"
          aria-label={`Delete ${notebook.name}`}
          title="Delete"
          disabled={rename.isPending}
          // Keep focus in the input, so the click lands before a blur could close the field.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            deleting.current = true
            onDelete()
          }}
          className="mr-2 flex size-6 shrink-0 items-center justify-center rounded-none bg-red-600 text-white transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-black disabled:opacity-50"
        >
          <Trash2 className="size-3.5" strokeWidth={2.5} />
        </button>
      }
    />
  )
}
