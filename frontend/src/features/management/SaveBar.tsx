import { Loader2, Save } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { Pending } from './savedChanges'

// Fixed at the bottom-right of Management (above BottomNav on phones): what Save will send,
// and the button that opens the confirm popup. Hidden while there is nothing unsaved at all.
export function SaveBar({ pending, busy, onSave }: { pending: Pending; busy: boolean; onSave: () => void }) {
  if (pending.total === 0 && pending.notReady === 0) return null
  const parts = [
    pending.creates.length && `${pending.creates.length} new`,
    pending.updates.length && `${pending.updates.length} edited`,
    pending.deletes.length && `${pending.deletes.length} deleted`,
  ].filter(Boolean)
  return (
    <div className="pointer-events-none fixed bottom-[calc(68px+env(safe-area-inset-bottom))] right-3 z-40 flex select-none flex-col items-end gap-1.5 md:bottom-5 md:right-5">
      {pending.notReady > 0 && (
        <span className="pointer-events-auto bg-white/95 px-2 py-0.5 text-xs text-red-600 shadow-sm">
          {pending.notReady} row{pending.notReady > 1 ? 's' : ''} with a problem, not sent
        </span>
      )}
      <button
        type="button"
        onClick={onSave}
        disabled={pending.total === 0 || busy}
        className={cn(
          'pointer-events-auto inline-flex h-12 items-center gap-2 bg-[#101010] px-5 text-base text-white shadow-[5px_5px_0_0_var(--color-lime)] transition-[transform,box-shadow,opacity]',
          'active:translate-x-0.5 active:translate-y-0.5 active:shadow-[3px_3px_0_0_var(--color-lime)] disabled:cursor-not-allowed disabled:opacity-40',
        )}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        Save
        {parts.length > 0 && <span className="text-sm text-white/70">· {parts.join(' · ')}</span>}
      </button>
    </div>
  )
}
