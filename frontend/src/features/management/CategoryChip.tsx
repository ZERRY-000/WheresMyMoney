import type { ButtonHTMLAttributes } from 'react'

import { cn } from '@/lib/utils'
import type { Category } from '@/types'

type ChipCategory = Pick<Category, 'name' | 'main_color' | 'highlight_color'>

// Figma: category-item. Background = highlight_color, dot = main_color.
function chipClass(size: 'md' | 'sm') {
  return cn(
    'inline-flex shrink-0 items-center justify-between rounded-full text-black',
    size === 'md'
      ? 'h-6 gap-6 pl-3 pr-1.5 text-xs font-extralight'
      : 'max-w-full gap-2 py-0.5 pl-2.5 pr-1.5 text-xs font-light',
  )
}

function ChipContent({ category, size }: { category: ChipCategory; size: 'md' | 'sm' }) {
  return (
    <>
      <span className="truncate">{category.name}</span>
      <span
        aria-hidden
        style={{ backgroundColor: category.main_color }}
        className={cn('shrink-0 rounded-full', size === 'md' ? 'size-4' : 'size-3')}
      />
    </>
  )
}

/** Clickable chip, used in the category bar. */
export function CategoryChip({
  category,
  selected = false,
  className,
  ...rest
}: { category: ChipCategory; selected?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      aria-pressed={selected}
      style={{ backgroundColor: category.highlight_color }}
      className={cn(
        chipClass('md'),
        'transition-shadow hover:shadow-[0_0_0_2px_rgba(0,0,0,0.15)]',
        selected && 'shadow-[0_0_0_2px_#000] hover:shadow-[0_0_0_2px_#000]',
        className,
      )}
    >
      <ChipContent category={category} size="md" />
    </button>
  )
}

/** Small read-only chip, used inside grid cells. */
export function CategoryTag({ category, className }: { category: ChipCategory; className?: string }) {
  return (
    <span style={{ backgroundColor: category.highlight_color }} className={cn(chipClass('sm'), className)}>
      <ChipContent category={category} size="sm" />
    </span>
  )
}
