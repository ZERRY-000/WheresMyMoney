import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Dispatch } from 'react'
import { toast } from 'sonner'

import { ApiError, saveChanges } from '@/api'

import type { DraftAction } from './draftRows'
import { toChangesInput, type Pending, type SavedAction } from './savedChanges'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Save sends every pending change in one POST /transactions/changes, all or nothing.
 * Success: the sent drafts, edits and deletes are cleared and the lists reload. A 400
 * marks each bad row with the backend's reason (by op and index); a row that is gone
 * ("transaction not found") is dropped, since it can't be saved any more.
 */
export function useSaveChanges(dispatchDrafts: Dispatch<DraftAction>, dispatchSaved: Dispatch<SavedAction>) {
  const queryClient = useQueryClient()
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  return useMutation({
    mutationFn: (p: Pending) => saveChanges(toChangesInput(p)),
    onSuccess: (res, p) => {
      const byNotebook = new Map<string, string[]>()
      for (const c of p.creates) byNotebook.set(c.notebookId, [...(byNotebook.get(c.notebookId) ?? []), c.row.key])
      for (const [notebookId, keys] of byNotebook) dispatchDrafts({ kind: 'removeMany', notebookId, keys })
      dispatchSaved({ kind: 'clear', txIds: [...p.updates.map((e) => e.tx.id), ...p.deletes.map((d) => d.tx.id)] })
      reload()
      const parts = [
        res.created.length && plural(res.created.length, 'new row'),
        res.updated.length && plural(res.updated.length, 'edit'),
        res.deleted.length && plural(res.deleted.length, 'deletion'),
      ].filter(Boolean)
      toast.success(`Saved ${parts.join(' · ')}`)
    },
    onError: (err, p) => {
      if (!(err instanceof ApiError) || err.itemErrors.length === 0) {
        toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`)
        return
      }
      const draftErrors = new Map<string, { key: string; message: string }[]>()
      const editErrors: { txId: string; message: string }[] = []
      const gone: string[] = []
      for (const e of err.itemErrors) {
        if (e.op === 'create' && p.creates[e.index]) {
          const c = p.creates[e.index]
          draftErrors.set(c.notebookId, [...(draftErrors.get(c.notebookId) ?? []), { key: c.row.key, message: e.message }])
        } else if (e.op === 'update' && p.updates[e.index]) {
          const id = p.updates[e.index].tx.id
          if (e.message === 'transaction not found') gone.push(id)
          else editErrors.push({ txId: id, message: e.message })
        } else if (e.op === 'delete' && p.deletes[e.index]) {
          gone.push(p.deletes[e.index].tx.id)
        }
      }
      for (const [notebookId, errors] of draftErrors) dispatchDrafts({ kind: 'rejected', notebookId, errors })
      if (editErrors.length) dispatchSaved({ kind: 'rejected', errors: editErrors })
      if (gone.length) {
        dispatchSaved({ kind: 'clear', txIds: gone })
        reload()
      }
      const n = err.itemErrors.length
      toast.error(
        `Nothing was saved: ${plural(n, 'row')} ${n === 1 ? 'has' : 'have'} a problem.` +
          (gone.length ? ` ${plural(gone.length, 'row')} no longer exist${gone.length === 1 ? 's' : ''} and ${gone.length === 1 ? 'was' : 'were'} dropped.` : '') +
          ' Fix the red rows and save again.',
      )
    },
  })
}
