// Pending changes to rows that are already saved: edits typed straight into the grid and
// rows marked for deletion. Like the draft rows, they stay until Save sends everything in
// one POST /transactions/changes, and they're kept per transaction across notebooks.
import type { Category, ChangesInput, Transaction } from '@/types'

import { fromTransaction, isBlank, isUnchanged, rowIssues, toInput, toUpdateInput, type DraftRow, type DraftState } from './draftRows'

/** Most changes one Save may send: maxBatchItems in backend/internal/handler/transaction.go. */
export const MAX_CHANGES = 500

export interface SavedEdit {
  notebookId: string
  tx: Transaction // the row as loaded, to compare against and to show "old → new"
  row: DraftRow
}

export interface SavedDelete {
  notebookId: string
  tx: Transaction
}

export interface SavedState {
  edits: Record<string, SavedEdit> // transaction id -> edit
  deletes: Record<string, SavedDelete> // transaction id -> marked for deletion
}

export const emptySaved: SavedState = { edits: {}, deletes: {} }

export type SavedAction =
  | { kind: 'edit'; notebookId: string; tx: Transaction; patch: Partial<DraftRow> }
  | { kind: 'revert'; txId: string }
  | { kind: 'toggleDelete'; notebookId: string; tx: Transaction }
  | { kind: 'rejected'; errors: { txId: string; message: string }[] } // a save's 400
  | { kind: 'clear'; txIds: string[] } // saved, or gone
  | { kind: 'dropNotebook'; notebookId: string } // the notebook was deleted
  | { kind: 'clearAll' }

const without = <T>(rec: Record<string, T>, ids: string[]) => {
  const next = { ...rec }
  for (const id of ids) delete next[id]
  return next
}

export function savedReducer(state: SavedState, a: SavedAction): SavedState {
  switch (a.kind) {
    case 'edit': {
      const base = state.edits[a.tx.id]?.row ?? fromTransaction(a.tx).row
      const row = { ...base, ...a.patch, serverError: undefined }
      // Typed back to what is saved: no longer an edit, so the highlight goes away.
      if (isUnchanged({ tx: a.tx, row })) return { ...state, edits: without(state.edits, [a.tx.id]) }
      return { ...state, edits: { ...state.edits, [a.tx.id]: { notebookId: a.notebookId, tx: a.tx, row } } }
    }
    case 'revert':
      return { ...state, edits: without(state.edits, [a.txId]) }
    case 'toggleDelete':
      if (state.deletes[a.tx.id]) return { ...state, deletes: without(state.deletes, [a.tx.id]) }
      // Deleting wins over an edit of the same row.
      return {
        edits: without(state.edits, [a.tx.id]),
        deletes: { ...state.deletes, [a.tx.id]: { notebookId: a.notebookId, tx: a.tx } },
      }
    case 'rejected': {
      const edits = { ...state.edits }
      for (const e of a.errors) {
        const edit = edits[e.txId]
        if (edit) edits[e.txId] = { ...edit, row: { ...edit.row, serverError: e.message } }
      }
      return { ...state, edits }
    }
    case 'clear':
      return { edits: without(state.edits, a.txIds), deletes: without(state.deletes, a.txIds) }
    case 'dropNotebook': {
      const ids = [...Object.values(state.edits), ...Object.values(state.deletes)]
        .filter((c) => c.notebookId === a.notebookId)
        .map((c) => c.tx.id)
      return { edits: without(state.edits, ids), deletes: without(state.deletes, ids) }
    }
    case 'clearAll':
      return emptySaved
  }
}

/** Everything Save would send, plus what can't be sent yet. Shared by the Save bar, the popup and the save itself. */
export interface Pending {
  creates: { notebookId: string; row: DraftRow }[] // draft rows that are ready
  updates: SavedEdit[] // edits that pass every check
  deletes: SavedDelete[]
  notReady: number // started drafts and edits with a problem: shown red, not sent
  total: number // creates + updates + deletes
}

export function collectPending(drafts: DraftState, saved: SavedState, byId: Map<string, Category>): Pending {
  const creates: Pending['creates'] = []
  let notReady = 0
  for (const [notebookId, rows] of Object.entries(drafts)) {
    for (const row of rows) {
      if (isBlank(row)) continue
      if (Object.keys(rowIssues(row, byId)).length === 0 && !row.serverError) creates.push({ notebookId, row })
      else notReady++
    }
  }
  const updates: SavedEdit[] = []
  for (const e of Object.values(saved.edits)) {
    if (Object.keys(rowIssues(e.row, byId)).length === 0 && !e.row.serverError) updates.push(e)
    else notReady++
  }
  const deletes = Object.values(saved.deletes)
  return { creates, updates, deletes, notReady, total: creates.length + updates.length + deletes.length }
}

/** The POST /transactions/changes body, in the same order as `p` (errors come back by index). */
export function toChangesInput(p: Pending): ChangesInput {
  return {
    create: p.creates.map((c) => ({ ...toInput(c.row), notebook_id: c.notebookId, source: c.row.source })),
    update: p.updates.map((e) => ({ ...toUpdateInput(e), id: e.tx.id })),
    delete: p.deletes.map((d) => d.tx.id),
  }
}

/** Unsaved work per notebook (started drafts, edits, deletes), for the sidebar badges. */
export function countByNotebook(drafts: DraftState, saved: SavedState): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const [id, rows] of Object.entries(drafts)) counts[id] = rows.filter((r) => !isBlank(r)).length
  for (const c of [...Object.values(saved.edits), ...Object.values(saved.deletes)]) {
    counts[c.notebookId] = (counts[c.notebookId] ?? 0) + 1
  }
  return counts
}
