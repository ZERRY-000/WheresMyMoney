// The category names of an imported file that matched none of the user's categories,
// grouped so each name is chosen once for all its rows (MatchCategoriesDialog).
import { CATEGORY_COLOR_NAMES, type CategoryColor } from '@/lib/colors'
import type { Category, ImportItem, TxType } from '@/types'

export interface UnmatchedGroup {
  key: string // type + "|" + lower-case name: how the backend matches names
  name: string // as first written in the file
  type: TxType
  rows: number
  otherType?: Category // the user's category of this name, but of the other type
}

const groupKey = (type: string, name: string) => `${type}|${name.toLowerCase()}`

/** The unmatched names in file order. Rows without a category name aren't in any group. */
export function unmatchedGroups(items: ImportItem[], categories: Category[]): UnmatchedGroup[] {
  const groups = new Map<string, UnmatchedGroup>()
  for (const it of items) {
    if (it.category_id !== null || it.category_name === '') continue
    const key = groupKey(it.type, it.category_name)
    const g = groups.get(key)
    if (g) {
      g.rows++
      continue
    }
    const lower = it.category_name.toLowerCase()
    const otherType = categories.find((c) => c.type !== it.type && c.name.toLowerCase() === lower)
    groups.set(key, { key, name: it.category_name, type: it.type, rows: 1, otherType })
  }
  return [...groups.values()]
}

/**
 * Gives every row of a matched group its category. The row's warnings go too: the only
 * warning import gives is about the category. Rows of a group left out keep theirs.
 */
export function applyMatches(items: ImportItem[], ids: Record<string, string>): ImportItem[] {
  return items.map((it) => {
    if (it.category_id !== null || it.category_name === '') return it
    const id = ids[groupKey(it.type, it.category_name)]
    return id ? { ...it, category_id: id, warnings: [] } : it
  })
}

/** Colours for n new categories: the ones the user doesn't use yet first, then round again. */
export function newCategoryColors(categories: Category[], n: number): CategoryColor[] {
  const used = new Set(categories.map((c) => c.color))
  const order = [...CATEGORY_COLOR_NAMES.filter((c) => !used.has(c)), ...CATEGORY_COLOR_NAMES.filter((c) => used.has(c))]
  return Array.from({ length: n }, (_, i) => order[i % order.length])
}
