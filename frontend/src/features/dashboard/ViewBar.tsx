import { Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

export type DashboardView = 'notebook' | 'graph'
export type ExportFormat = 'csv' | 'xlsx'

const VIEWS: [DashboardView, string][] = [
  ['notebook', 'Notebook'],
  ['graph', 'Graph'],
]

const FORMATS: [ExportFormat, string][] = [
  ['csv', 'CSV'],
  ['xlsx', 'XLSX'],
]

// Figma: Frame 5 (10:650), the fixed bar at the bottom of the Dashboard. The picked view
// is dark green, the other light green. The Export group at the right end isn't in the
// draft; it downloads the rows the Notebook view shows (same filters), in either view.
export function ViewBar({
  value,
  onChange,
  onExport,
  exporting,
  canExport,
}: {
  value: DashboardView
  onChange: (v: DashboardView) => void
  onExport: (format: ExportFormat) => void
  exporting: ExportFormat | null // the download in progress, if any
  canExport: boolean // false while no notebook is picked
}) {
  return (
    <div className="flex h-[50px] shrink-0 select-none items-center gap-4 bg-mint pl-4 sm:gap-16 lg:pl-[34px]">
      {/* hidden on phones so the tabs and Export still fit one row; the tabs keep their aria-label */}
      <span className="hidden min-w-9 text-base font-medium text-black sm:inline">View</span>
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
      <div role="group" aria-label="Export" className="ml-auto flex shrink-0 items-center gap-1 pr-2 sm:gap-2 sm:pr-4 lg:pr-[34px]">
        <span className="mr-2 hidden text-base font-medium text-black sm:inline">Export</span>
        {FORMATS.map(([id, label]) => {
          const running = exporting === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => onExport(id)}
              disabled={!canExport || exporting !== null}
              aria-busy={running}
              title={canExport ? `Download the rows shown as ${label}` : 'Pick one or more notebooks to export'}
              className="relative flex h-[34px] items-center bg-grass px-2.5 text-sm font-light text-white transition-colors hover:bg-[#37a83f] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-grass sm:px-4 sm:text-base"
            >
              {/* the label stays (invisible) under the spinner, so the button keeps its width */}
              <span className={cn(running && 'invisible')}>{label}</span>
              {running && <Loader2 aria-hidden className="absolute inset-0 m-auto size-4 animate-spin" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
