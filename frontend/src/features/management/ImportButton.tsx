import { useMutation } from '@tanstack/react-query'
import { FileUp, Loader2 } from 'lucide-react'
import { useRef, useState, type Dispatch } from 'react'
import { toast } from 'sonner'

import { importTransactions } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'
import type { Category, ImportItem, ImportResult } from '@/types'

import { fromImport, type DraftAction } from './draftRows'
import { applyMatches, unmatchedGroups, type UnmatchedGroup } from './importMatch'
import { MatchCategoriesDialog } from './MatchCategoriesDialog'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The toolbar's Import button: pick a .csv or .xlsx file (the export format) and its rows
 * become new rows of the open notebook, to check and fix before Save. The backend only
 * reads the file; nothing is saved until Save. Category names the user doesn't have are
 * matched first (MatchCategoriesDialog); rows it couldn't read are listed in a popup after.
 */
export function ImportButton({
  notebookId,
  categories,
  dispatch,
}: {
  notebookId: string
  categories: Category[]
  dispatch: Dispatch<DraftAction>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [matching, setMatching] = useState<{ file: string; res: ImportResult; groups: UnmatchedGroup[] } | null>(null)
  const [skipped, setSkipped] = useState<{ file: string; errors: ImportResult['errors']; added: number } | null>(null)

  function addRows(file: string, items: ImportItem[], errors: ImportResult['errors']) {
    if (items.length) {
      dispatch({ kind: 'addMany', notebookId, rows: items.map(fromImport) })
      const warned = items.filter((it) => it.warnings.length).length
      toast.success(
        `Added ${plural(items.length, 'row')} from ${file}. Check them and Save.` +
          (warned ? ` ${plural(warned, 'row')} need${warned === 1 ? 's' : ''} a category (amber).` : ''),
      )
    }
    if (errors.length) setSkipped({ file, errors, added: items.length })
  }

  const upload = useMutation({
    mutationFn: (file: File) => importTransactions(notebookId, file),
    onSuccess: (res, file) => {
      // the groups are fixed now: categories created in the popup must not make them vanish
      const groups = unmatchedGroups(res.items, categories)
      if (groups.length) setMatching({ file: file.name, res, groups })
      else addRows(file.name, res.items, res.errors)
    },
    onError: (err) => toast.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`),
  })

  return (
    <>
      <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={upload.isPending} title="Add rows from a .csv or .xlsx file (the Export format)">
        {upload.isPending ? <Loader2 className="animate-spin" /> : <FileUp />} Import
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so picking the same file again still fires onChange
          if (file) upload.mutate(file)
        }}
      />

      {matching && (
        <MatchCategoriesDialog
          file={matching.file}
          groups={matching.groups}
          categories={categories}
          onApply={(ids) => {
            setMatching(null)
            addRows(matching.file, applyMatches(matching.res.items, ids), matching.res.errors)
          }}
          onCancel={() => {
            setMatching(null)
            toast(`Import of ${matching.file} cancelled`)
          }}
        />
      )}

      <Dialog open={skipped !== null} onOpenChange={(open) => !open && setSkipped(null)}>
        <DialogContent className="max-w-[min(640px,calc(100%-32px))] border-2 border-black">
          {skipped && (
            <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
              <DialogTitle className="select-none pr-10 text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
                Rows not imported
              </DialogTitle>
              <DialogDescription className="text-base text-black">
                {skipped.added > 0
                  ? `${plural(skipped.added, 'row')} of ${skipped.file} ${skipped.added === 1 ? 'was' : 'were'} added. `
                  : `Nothing in ${skipped.file} could be added. `}
                {plural(skipped.errors.length, 'row')} could not be read. Fix {skipped.errors.length === 1 ? 'it' : 'them'} in the file and import again, or type{' '}
                {skipped.errors.length === 1 ? 'it' : 'them'} in.
              </DialogDescription>
              <div className="max-h-[40vh] w-full overflow-auto border border-neutral-300">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 bg-neutral-100 text-left text-neutral-600">
                    <tr>
                      <th className="w-20 border-b border-neutral-300 px-3 py-1.5 font-medium">Row</th>
                      <th className="border-b border-neutral-300 px-3 py-1.5 font-medium">Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {skipped.errors.map((e) => (
                      <tr key={e.row} className="border-b border-neutral-200 last:border-0">
                        <td className="px-3 py-1.5 tabular-nums">{e.row}</td>
                        <td className="px-3 py-1.5 text-red-600">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AuthButton type="button" autoFocus onClick={() => setSkipped(null)}>
                OK
              </AuthButton>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
