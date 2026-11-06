import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'
import type { Notebook } from '@/types'

import { DeleteNotebookDialog } from './DeleteNotebookDialog'
import { NewNotebookBar } from './NewNotebookBar'
import { RenameNotebookField } from './RenameNotebookField'

// Figma: Notebook-nav-bar (1:310). Management picks one notebook to add rows to; the
// Dashboard (`multiple`) toggles several, and each picked row gets a right stroke that
// alternates between two yellows so neighbouring picks stay apart. The "+" bar that adds a
// notebook is pinned under the list (at the right end on phones) while the list scrolls.
// The square pencil at the end of each row renames that notebook in place; the rename field
// has a trash square that opens the delete confirm.
export function NotebookSidebar({
  notebooks,
  selectedIds,
  multiple = false,
  pendingByNotebook = {},
  onSelect,
  onCreated,
  onDeleted,
}: {
  notebooks: Notebook[]
  selectedIds: string[]
  multiple?: boolean
  pendingByNotebook?: Record<string, number>
  onSelect: (id: string) => void
  onCreated?: (nb: Notebook) => void
  onDeleted?: (nb: Notebook) => void
}) {
  // Position of each selected row among the selected ones (top to bottom), for its stroke.
  const order = new Map(notebooks.filter((nb) => selectedIds.includes(nb.id)).map((nb, i) => [nb.id, i]))

  // The row whose pencil was clicked; that row shows the name field instead.
  const [editingId, setEditingId] = useState<string | null>(null)
  // The notebook waiting for the delete confirm. Kept here, not in the rename field, which
  // closes as the popup opens.
  const [deleting, setDeleting] = useState<Notebook | null>(null)

  // A new notebook lands at the end of the list, which may be scrolled out of sight.
  const listRef = useRef<HTMLUListElement>(null)
  const revealId = useRef<string | null>(null)
  useEffect(() => {
    if (!revealId.current) return
    const row = listRef.current?.querySelector(`[data-notebook-id="${revealId.current}"]`)
    if (row) {
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      revealId.current = null
    }
  }, [notebooks])

  return (
    <aside className="flex shrink-0 select-none flex-col gap-4 bg-forest py-4 md:w-[240px] md:gap-9 md:pb-0 md:pt-9">
      <h2 className="px-5 text-xl font-medium text-[#fffefe]">Notebook</h2>
      <div className="flex min-h-0 md:flex-1 md:flex-col">
        <ul
          ref={listRef}
          className="flex min-w-0 flex-1 overflow-x-auto md:flex-col md:overflow-x-hidden md:overflow-y-auto"
        >
          {notebooks.map((nb) => {
            const position = order.get(nb.id)
            const active = position !== undefined
            const stroke = active && multiple ? (position % 2 === 0 ? 'border-pick-1' : 'border-pick-2') : null
            const pending = pendingByNotebook[nb.id] ?? 0
            if (editingId === nb.id) {
              return (
                <li key={nb.id} data-notebook-id={nb.id} className="flex shrink-0">
                  <RenameNotebookField
                    notebook={nb}
                    // A slow save must not close the editor another row's pencil opened meanwhile.
                    onDone={() => setEditingId((cur) => (cur === nb.id ? null : cur))}
                    onDelete={() => {
                      setEditingId(null)
                      setDeleting(nb)
                    }}
                  />
                </li>
              )
            }
            return (
              <li
                key={nb.id}
                data-notebook-id={nb.id}
                className={cn(
                  'flex h-10 shrink-0 items-center',
                  active ? 'bg-lime text-lime-text' : 'bg-moss text-moss-text',
                  stroke && ['border-r-[6px]', stroke],
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelect(nb.id)}
                  aria-current={!multiple && active ? 'true' : undefined}
                  aria-pressed={multiple ? active : undefined}
                  className={cn(
                    'flex h-full min-w-0 flex-1 items-center justify-between gap-3 pl-4 pr-2 text-left text-sm font-medium transition-colors',
                    !active && 'hover:text-[#5cc04f]',
                  )}
                >
                  <span className="truncate">{nb.name}</span>
                  {pending > 0 && (
                    <span
                      title={`${pending} unsaved row${pending > 1 ? 's' : ''}`}
                      className={cn(
                        'rounded-full px-1.5 text-xs',
                        active ? 'bg-lime-text text-lime' : 'bg-moss-text text-forest',
                      )}
                    >
                      {pending}
                    </span>
                  )}
                </button>
                {/* Square, in the row's colours swapped, like the pending badge. */}
                <button
                  type="button"
                  aria-label={`Rename ${nb.name}`}
                  title="Rename"
                  onClick={() => setEditingId(nb.id)}
                  className={cn(
                    'mr-2 flex size-6 shrink-0 items-center justify-center rounded-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white',
                    active ? 'bg-lime-text text-lime hover:bg-forest' : 'bg-moss-text text-forest hover:bg-[#5cc04f]',
                  )}
                >
                  <Pencil className="size-3.5" strokeWidth={2.5} />
                </button>
              </li>
            )
          })}
        </ul>
        <NewNotebookBar
          onCreated={(nb) => {
            revealId.current = nb.id
            onCreated?.(nb)
          }}
        />
      </div>
      <DeleteNotebookDialog
        notebook={deleting}
        unsavedRows={deleting ? (pendingByNotebook[deleting.id] ?? 0) : 0}
        onClose={() => setDeleting(null)}
        onDeleted={onDeleted}
      />
    </aside>
  )
}
