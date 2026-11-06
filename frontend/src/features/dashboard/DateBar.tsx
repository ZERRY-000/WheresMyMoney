import { Calendar } from 'lucide-react'
import { useState } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDayRange, type DayRange } from '@/lib/date'

import { RangeCalendar } from './RangeCalendar'

// Fixed bar above the View bar. Figma: calender-filter (10:633) is the pill; the calendar
// (10:444) pops up 12px above it. The draft leaves the bar itself open, so it copies the
// View bar's row ("label, 64px, control") on the category bar's grey.
export function DateBar({ value, onChange }: { value: DayRange; onChange: (r: DayRange) => void }) {
  const [draft, setDraft] = useState<DayRange | null>(null)
  return (
    <div className="flex shrink-0 select-none items-center gap-4 border-t border-neutral-200 bg-shelf px-4 py-2 sm:gap-16 lg:pl-[34px]">
      <span className="min-w-9 text-base font-medium text-black">Date</span>
      <Popover onOpenChange={(open) => !open && setDraft(null)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-[42px] w-full max-w-[318px] items-center justify-between gap-2 rounded-[5px] bg-white pl-[17px] pr-[7px] text-base font-light text-black shadow-[0_0_0_1px_rgba(0,0,0,0.08)] transition-shadow hover:shadow-[0_0_0_1px_rgba(0,0,0,0.3)] data-[state=open]:shadow-[0_0_0_2px_var(--color-lime-text)]"
          >
            <span className="truncate">{formatDayRange(draft ?? value)}</span>
            <Calendar aria-hidden className="size-5 shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={12}
          className="w-[318px] rounded-2xl border border-[#d9d9d9] bg-white p-4 shadow-lg ring-0"
        >
          <RangeCalendar value={value} onChange={onChange} onDraft={setDraft} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
