import type { ReactNode } from 'react'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton } from '@/features/auth/AuthInputs'

/**
 * The rows that could not be added (an import's unreadable rows, or what the AI read that
 * failed the checks), each with its problem. Shown after the good rows were added.
 */
export function SkippedRowsDialog({
  open,
  title,
  description,
  rowLabel = 'Row',
  errors,
  onClose,
}: {
  open: boolean
  title: string
  description: ReactNode
  rowLabel?: string
  errors: { row: number; message: string }[]
  onClose: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[min(640px,calc(100%-32px))] border-2 border-black">
        <div className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
          <DialogTitle className="select-none pr-10 text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
            {title}
          </DialogTitle>
          <DialogDescription className="text-base text-black">{description}</DialogDescription>
          <div className="max-h-[40vh] w-full overflow-auto border border-neutral-300">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-neutral-100 text-left text-neutral-600">
                <tr>
                  <th className="w-20 border-b border-neutral-300 px-3 py-1.5 font-medium">{rowLabel}</th>
                  <th className="border-b border-neutral-300 px-3 py-1.5 font-medium">Problem</th>
                </tr>
              </thead>
              <tbody>
                {errors.map((e) => (
                  <tr key={e.row} className="border-b border-neutral-200 last:border-0">
                    <td className="px-3 py-1.5 tabular-nums">{e.row}</td>
                    <td className="px-3 py-1.5 text-red-600">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AuthButton type="button" autoFocus onClick={onClose}>
            OK
          </AuthButton>
        </div>
      </DialogContent>
    </Dialog>
  )
}
