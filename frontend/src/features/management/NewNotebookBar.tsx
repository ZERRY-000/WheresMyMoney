import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { createNotebook } from '@/api'
import type { Notebook } from '@/types'

import { NotebookNameInput } from './NotebookNameInput'

// Figma: the "+" bar under the notebook list. A click turns the bar itself into a name
// field; Enter or clicking away adds the notebook, a blank name or Escape adds nothing.
export function NewNotebookBar({ onCreated }: { onCreated?: (nb: Notebook) => void }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)

  const create = useMutation({
    mutationFn: createNotebook,
    onSuccess: (nb) => {
      // Put it in the list now, so it is there the moment the bar turns back into "+".
      queryClient.setQueryData<Notebook[]>(['notebooks'], (old) => [...(old ?? []), nb])
      void queryClient.invalidateQueries({ queryKey: ['notebooks'] })
      setEditing(false)
      onCreated?.(nb)
    },
    onError: (err) => toast.error(`Couldn't add notebook: ${err instanceof Error ? err.message : String(err)}`),
  })

  if (editing) {
    return (
      <NotebookNameInput pending={create.isPending} onCommit={(name) => create.mutate(name)} onCancel={() => setEditing(false)} />
    )
  }

  return (
    <button
      type="button"
      aria-label="New notebook"
      title="New notebook"
      onClick={() => setEditing(true)}
      className="flex h-10 w-10 shrink-0 items-center justify-center bg-sprout text-black transition-colors hover:bg-mint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lime-text md:w-full"
    >
      <Plus strokeWidth={3} className="size-4" />
    </button>
  )
}
