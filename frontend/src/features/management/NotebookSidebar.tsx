import { cn } from '@/lib/utils'
import type { Notebook } from '@/types'

// Figma: Notebook-nav-bar (1:310). Management picks one notebook to add rows to; the
// Dashboard (`multiple`) toggles several, and each picked row gets a right stroke that
// alternates between two yellows so neighbouring picks stay apart.
export function NotebookSidebar({
  notebooks,
  selectedIds,
  multiple = false,
  pendingByNotebook = {},
  onSelect,
}: {
  notebooks: Notebook[]
  selectedIds: string[]
  multiple?: boolean
  pendingByNotebook?: Record<string, number>
  onSelect: (id: string) => void
}) {
  // Position of each selected row among the selected ones (top to bottom), for its stroke.
  const order = new Map(notebooks.filter((nb) => selectedIds.includes(nb.id)).map((nb, i) => [nb.id, i]))
  return (
    <aside className="flex shrink-0 select-none flex-col gap-4 bg-forest py-4 md:w-[240px] md:gap-9 md:py-9">
      <h2 className="px-5 text-xl font-medium text-[#fffefe]">Notebook</h2>
      <ul className="flex overflow-x-auto md:flex-col md:overflow-visible">
        {notebooks.map((nb) => {
          const position = order.get(nb.id)
          const active = position !== undefined
          const stroke = active && multiple ? (position % 2 === 0 ? 'border-pick-1' : 'border-pick-2') : null
          const pending = pendingByNotebook[nb.id] ?? 0
          return (
            <li key={nb.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(nb.id)}
                aria-current={!multiple && active ? 'true' : undefined}
                aria-pressed={multiple ? active : undefined}
                className={cn(
                  'flex h-10 w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium transition-colors',
                  active ? 'bg-lime text-lime-text' : 'bg-moss text-moss-text hover:text-[#5cc04f]',
                  stroke && ['border-r-[6px]', stroke],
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
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
