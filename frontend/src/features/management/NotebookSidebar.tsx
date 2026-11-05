import { cn } from '@/lib/utils'
import type { Notebook } from '@/types'

// Figma: Notebook-nav-bar (1:310). One notebook at a time: Management adds rows to it.
export function NotebookSidebar({
  notebooks,
  selectedId,
  pendingByNotebook,
  onSelect,
}: {
  notebooks: Notebook[]
  selectedId: string | null
  pendingByNotebook: Record<string, number>
  onSelect: (id: string) => void
}) {
  return (
    <aside className="flex shrink-0 select-none flex-col gap-4 bg-forest py-4 md:w-[240px] md:gap-9 md:py-9">
      <h2 className="px-5 text-xl font-medium text-[#fffefe]">Notebook</h2>
      <ul className="flex overflow-x-auto md:flex-col md:overflow-visible">
        {notebooks.map((nb) => {
          const active = nb.id === selectedId
          const pending = pendingByNotebook[nb.id] ?? 0
          return (
            <li key={nb.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(nb.id)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'flex h-10 w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium transition-colors',
                  active ? 'bg-lime text-lime-text' : 'bg-moss text-moss-text hover:text-[#5cc04f]',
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
