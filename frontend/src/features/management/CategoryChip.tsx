import type { ButtonHTMLAttributes } from 'react'

import { CATEGORY_COLORS } from '@/lib/colors'
import { cn } from '@/lib/utils'
import type { Category } from '@/types'

type ChipCategory = Pick<Category, 'name' | 'color'>

// Figma: category-item. Background = the colour's highlight (light), dot = its main (dark).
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
        style={{ backgroundColor: CATEGORY_COLORS[category.color].main }}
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
      style={{ backgroundColor: CATEGORY_COLORS[category.color].highlight }}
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

/** Read-only chip: small inside grid cells, full size as the create popup's preview. */
export function CategoryTag({
  category,
  size = 'sm',
  className,
}: {
  category: ChipCategory
  size?: 'md' | 'sm'
  className?: string
}) {
  return (
    <span style={{ backgroundColor: CATEGORY_COLORS[category.color].highlight }} className={cn(chipClass(size), className)}>
      <ChipContent category={category} size={size} />
    </span>
  )
}
