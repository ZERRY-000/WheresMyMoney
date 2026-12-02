import { X } from 'lucide-react'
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

/**
 * Read-only chip: small inside grid cells, full size as the create popup's preview and in
 * the category bar's edit mode, where `onClick` makes the name and dot a button (rename)
 * and `onDelete` adds an × after the dot: two sibling buttons, as one can't hold the other.
 */
export function CategoryTag({
  category,
  size = 'sm',
  className,
  onClick,
  onDelete,
}: {
  category: ChipCategory
  size?: 'md' | 'sm'
  className?: string
  onClick?: () => void
  onDelete?: () => void
}) {
  return (
    <span
      style={{ backgroundColor: CATEGORY_COLORS[category.color].highlight }}
      className={cn(
        chipClass(size),
        onDelete && 'pr-1',
        // the button takes over the left padding, so the whole chip up to the × is clickable
        onClick && 'pl-0 transition-shadow hover:shadow-[0_0_0_2px_rgba(0,0,0,0.15)]',
        className,
      )}
    >
      {onClick ? (
        <button
          type="button"
          aria-label={`Edit ${category.name}`}
          title={`Edit ${category.name}`}
          // keep focus where it was, like the ×
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className={cn(
            'inline-flex h-full min-w-0 cursor-pointer items-center justify-between rounded-l-full focus-visible:outline-2 focus-visible:outline-black',
            size === 'md' ? 'gap-6 pl-3' : 'gap-2 pl-2.5',
          )}
        >
          <ChipContent category={category} size={size} />
        </button>
      ) : (
        <ChipContent category={category} size={size} />
      )}
      {onDelete && (
        <button
          type="button"
          aria-label={`Delete ${category.name}`}
          title={`Delete ${category.name}`}
          // keep focus where it was (the grid cell), like a chip click
          onMouseDown={(e) => e.preventDefault()}
          onClick={onDelete}
          className="-ml-4 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-black hover:text-white focus-visible:outline-2 focus-visible:outline-black"
        >
          <X className="size-3.5" />
        </button>
      )}
    </span>
  )
}
