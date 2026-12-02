import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useReducer, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { listCategories, listNotebooks } from '@/api'
import { Navbar } from '@/components/Navbar'
import { CategoryBar } from '@/features/management/CategoryBar'
import { draftReducer, isBlank, isUnchanged, type EditState } from '@/features/management/draftRows'
import { NotebookSidebar } from '@/features/management/NotebookSidebar'
import { TransactionGrid, type FocusRequest } from '@/features/management/TransactionGrid'
import type { Category } from '@/types'

// Figma: Desktop - 1 (1:3). Pick a notebook on the left, key rows into the grid, save them together.
export function ManagementPage() {
  const notebooks = useQuery({ queryKey: ['notebooks'], queryFn: listNotebooks })
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories })

  const [params, setParams] = useSearchParams()
  const selectedId = params.get('nb') ?? notebooks.data?.[0]?.id ?? null

  const [drafts, dispatch] = useReducer(draftReducer, {})
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<FocusRequest>(null)
  // the saved row being edited; one at a time, dropped when the notebook changes
  const [edit, setEdit] = useState<EditState | null>(null)
  const rows = selectedId ? (drafts[selectedId] ?? []) : []

  // Like a spreadsheet, there is always at least one empty row to type into.
  useEffect(() => {
    if (selectedId && rows.length === 0) dispatch({ kind: 'add', notebookId: selectedId })
  }, [selectedId, rows.length])

  const pendingByNotebook = Object.fromEntries(
    Object.entries(drafts).map(([id, rs]) => [id, rs.filter((r) => !isBlank(r)).length]),
  )
  const hasUnsaved = Object.values(pendingByNotebook).some((n) => n > 0) || (edit !== null && !isUnchanged(edit))

  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  const editActive = edit !== null && edit.row.key === activeKey
  const activeRow = editActive ? edit.row : rows.find((r) => r.key === activeKey)

  // A chip click fills the row being edited (a draft or the open saved row), or the first
  // empty draft row when none is.
  function pickCategory(c: Category) {
    if (!selectedId) return
    if (editActive) {
      setEdit({ ...edit, row: { ...edit.row, categoryId: c.id, type: c.type, serverError: undefined } })
      return
    }
    const target = activeRow ?? rows.find(isBlank)
    if (target) {
      dispatch({ kind: 'update', notebookId: selectedId, key: target.key, patch: { categoryId: c.id, type: c.type } })
      if (!activeRow) setFocusRequest({ key: target.key, field: 'topic' })
    } else {
      dispatch({ kind: 'add', notebookId: selectedId, row: { categoryId: c.id, type: c.type } })
      setFocusRequest({ key: 'last', field: 'topic' })
    }
  }

  const onFocusRequest = useCallback((req: FocusRequest) => setFocusRequest(req), [])

  return (
    <div className="flex h-svh flex-col bg-white">
      <Navbar variant="member" />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <NotebookSidebar
          notebooks={notebooks.data ?? []}
          selectedIds={selectedId ? [selectedId] : []}
          pendingByNotebook={pendingByNotebook}
          onSelect={(id) => {
            setActiveKey(null)
            setEdit(null)
            setParams({ nb: id })
          }}
          // A new notebook is picked right away, ready for its first rows.
          onCreated={(nb) => {
            setActiveKey(null)
            setEdit(null)
            setParams({ nb: nb.id })
          }}
          // Its unsaved rows go with it. If it was the open one, fall back to the first notebook.
          onDeleted={(nb) => {
            dispatch({ kind: 'drop', notebookId: nb.id })
            if (nb.id === selectedId) {
              setActiveKey(null)
              setEdit(null)
              setParams({})
            }
          }}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <CategoryBar
            categories={categories.data ?? []}
            selectedIds={activeRow?.categoryId ? [activeRow.categoryId] : []}
            onPick={pickCategory}
          />
          {selectedId ? (
            <TransactionGrid
              key={selectedId}
              notebookId={selectedId}
              rows={rows}
              dispatch={dispatch}
              categories={categories.data ?? []}
              activeKey={activeKey}
              onActiveChange={setActiveKey}
              focusRequest={focusRequest}
              onFocusRequest={onFocusRequest}
              edit={edit}
              onEditChange={setEdit}
            />
          ) : (
            <p className="p-8 text-neutral-400">{notebooks.isPending ? 'Loading…' : 'No notebooks yet. Add one with the + button.'}</p>
          )}
        </main>
      </div>
    </div>
  )
}
