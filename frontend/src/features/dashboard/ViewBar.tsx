import { cn } from '@/lib/utils'

export type DashboardView = 'notebook' | 'linegraph'

const VIEWS: [DashboardView, string][] = [
  ['notebook', 'Notebook'],
  ['linegraph', 'Linegraph'],
]

// Figma: Frame 5 (10:650), the fixed bar at the bottom of the Dashboard. The picked view
// is dark green, the other light green.
export function ViewBar({ value, onChange }: { value: DashboardView; onChange: (v: DashboardView) => void }) {
  return (
    <div className="flex h-[50px] shrink-0 select-none items-center gap-4 bg-mint pl-4 sm:gap-16 lg:pl-[34px]">
      <span className="min-w-9 text-base font-medium text-black">View</span>
      <div role="tablist" aria-label="View" className="flex h-full">
        {VIEWS.map(([id, label]) => {
          const active = id === value
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(id)}
              className={cn(
                'flex h-full items-center px-4 text-base text-white transition-colors sm:px-8',
                active ? 'bg-moss font-medium' : 'bg-grass font-light hover:bg-[#37a83f]',
              )}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
