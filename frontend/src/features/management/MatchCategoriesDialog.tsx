import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { createCategory } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import { cn } from '@/lib/utils'
import type { Category, TxType } from '@/types'

import { CategoryBar } from './CategoryBar'
import { OutlineButton } from './ChangesDialog'
import { CategoryForm } from './CreateCategoryDialog'
import { newCategoryColors, type UnmatchedGroup } from './importMatch'

const NEW = 'new'
const NONE = ''
const isId = (choice: string | undefined) => !!choice && choice !== NEW && choice !== NONE

/**
 * Shown after an import whose file names categories the user doesn't have, before its rows
 * are added. Each name is chosen once for all its rows: one of the user's categories of the
 * same type, a new category of that name (created on Apply), or none (the rows keep their
 * warning). Skip adds the rows as they are; closing the popup cancels the import.
 *
 * Like Management, a category bar sits on top: a chip click fills the active name (the row
 * last clicked), and its "+" turns the popup into a create page with Back. A category made
 * there is created at once and given to the active name when the type fits.
 */
export function MatchCategoriesDialog({
  file,
  groups,
  categories,
  onApply,
  onCancel,
}: {
  file: string
  groups: UnmatchedGroup[]
  categories: Category[]
  onApply: (ids: Record<string, string>) => void // group key -> category id; a group left out stays empty
  onCancel: () => void
}) {
  const queryClient = useQueryClient()
  // A name the user has under the other type most likely belongs there, so it starts as none.
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(groups.map((g) => [g.key, g.otherType ? NONE : NEW])),
  )
  const [active, setActive] = useState(groups[0]?.key ?? '')
  const [adding, setAdding] = useState<TxType | null>(null) // set: the create page is shown
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toCreate = groups.filter((g) => choices[g.key] === NEW)
  const activeGroup = groups.find((g) => g.key === active)

  function choose(key: string, choice: string) {
    setChoices((prev) => ({ ...prev, [key]: choice }))
    setError(null)
    setNote(null)
  }

  function focusRow(key: string) {
    setActive(key)
    setNote(null)
  }

  // A chip fills the active name, when it is of the same type (the rows' type comes from the file).
  function pick(c: Category) {
    if (!activeGroup) return
    if (c.type !== activeGroup.type) {
      setNote(`“${activeGroup.name}” rows are ${activeGroup.type}: pick an ${activeGroup.type} category for them.`)
      return
    }
    choose(activeGroup.key, c.id)
  }

  async function apply() {
    setBusy(true)
    setError(null)
    const ids = { ...choices }
    const colors = newCategoryColors(categories, toCreate.length)
    let created = 0
    // One at a time; each success is kept in choices, so Apply after a failure doesn't create it twice.
    for (const [i, g] of toCreate.entries()) {
      try {
        const c = await createCategory({ name: g.name, type: g.type, color: colors[i] })
        queryClient.setQueryData<Category[]>(['categories'], (old) => old && [...old, c])
        ids[g.key] = c.id
        setChoices((prev) => ({ ...prev, [g.key]: c.id }))
        created++
      } catch (err) {
        setError(`Couldn't create "${g.name}": ${err instanceof Error ? err.message : String(err)}`)
        break
      }
    }
    if (created) {
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(`Created ${created} ${created === 1 ? 'category' : 'categories'}`)
    }
    setBusy(false)
    if (Object.values(ids).includes(NEW)) return // a create failed: the error is shown, fix and Apply again
    onApply(Object.fromEntries(Object.entries(ids).filter(([, id]) => id !== NONE)))
  }

  return (
    <Dialog
      open
      // On the create page, Esc and × only go back; on the match page they cancel the import.
      onOpenChange={(open) => {
        if (open || busy) return
        if (adding) setAdding(null)
        else onCancel()
      }}
    >
      <DialogContent className="max-w-[min(720px,calc(100%-32px))] border-2 border-black" {...(adding ? { 'aria-describedby': undefined } : {})}>
        {adding ? (
          <CategoryForm
            initialType={adding}
            initialName={activeGroup?.type === adding ? activeGroup.name : ''}
            onBack={() => setAdding(null)}
            // the popup can switch the type; the new category goes to the active name only if it fits
            onCreated={(c) => activeGroup && c.type === activeGroup.type && choose(activeGroup.key, c.id)}
            onDone={() => setAdding(null)}
          />
        ) : (
          <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
            <DialogTitle className="select-none pr-10 text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
              Match categories
            </DialogTitle>
            <DialogDescription className="text-base text-black">
              {file} has {groups.length === 1 ? 'a category' : `${groups.length} categories`} you don't have. Pick what each one
              becomes for all its rows, or click a row and then a category. Close this to cancel the import.
            </DialogDescription>

            <CategoryBar
              categories={categories}
              selectedIds={isId(choices[active]) ? [choices[active]] : []}
              onPick={pick}
              onAdd={setAdding}
              editable={false}
              wrap
              className="w-full sm:gap-4 lg:min-h-0 lg:gap-4 lg:pl-4"
            />
            {note && (
              <p role="status" className="-mt-2 text-sm text-amber-700">
                {note}
              </p>
            )}

            <div className="max-h-[40vh] w-full overflow-auto border border-neutral-300">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-neutral-100 text-left text-neutral-600">
                  <tr>
                    <th className="border-b border-neutral-300 px-3 py-1.5 font-medium">In the file</th>
                    <th className="w-16 border-b border-neutral-300 px-3 py-1.5 text-right font-medium">Rows</th>
                    <th className="border-b border-neutral-300 px-3 py-1.5 font-medium">Becomes</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => {
                    const options = categories.filter((c) => c.type === g.type)
                    const createdId = isId(choices[g.key]) && !options.some((c) => c.id === choices[g.key])
                    const isActive = g.key === active
                    return (
                      <tr
                        key={g.key}
                        data-active={isActive || undefined}
                        onClick={() => focusRow(g.key)}
                        className={cn(
                          'cursor-pointer border-b border-neutral-200 align-top last:border-0',
                          isActive && 'bg-mint/60 outline-2 -outline-offset-2 outline-lime-text',
                        )}
                      >
                        <td className="px-3 py-2">
                          <div className="font-medium">{g.name}</div>
                          <div className={g.type === 'income' ? 'text-money-in' : 'text-neutral-500'}>{g.type}</div>
                          {g.otherType && (
                            <div className="text-xs text-amber-700">
                              “{g.otherType.name}” is an {g.otherType.type} category
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{g.rows}</td>
                        <td className="px-3 py-2">
                          <label className="relative block">
                            <span className="sr-only">
                              {g.name} ({g.type}) becomes
                            </span>
                            <select
                              value={choices[g.key]}
                              disabled={busy}
                              onFocus={() => focusRow(g.key)}
                              onChange={(e) => choose(g.key, e.target.value)}
                              className="h-9 w-full min-w-[200px] cursor-pointer appearance-none border-2 border-black bg-white pl-2 pr-8 text-sm text-black outline-none focus-visible:ring-2 focus-visible:ring-lime-text disabled:cursor-default disabled:opacity-50"
                            >
                              <option value={NEW}>
                                Create “{g.name}” (new {g.type} category)
                              </option>
                              {/* still loading the refetched list: keep the just-created category selectable */}
                              {createdId && <option value={choices[g.key]}>{g.name}</option>}
                              {options.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                              <option value={NONE}>Leave empty</option>
                            </select>
                            <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2" />
                          </label>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}

            <div className="mt-2 flex flex-wrap gap-4">
              <OutlineButton onClick={() => onApply({})} disabled={busy} title="Add the rows with these categories left empty">
                Skip
              </OutlineButton>
              <AuthButton
                type="button"
                autoFocus
                onClick={() => void apply()}
                disabled={busy}
                className="inline-flex w-auto min-w-[140px] items-center justify-center gap-2 px-5 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy && <Loader2 className="size-5 animate-spin" />}
                {toCreate.length ? `Create ${toCreate.length} and apply` : 'Apply'}
              </AuthButton>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
