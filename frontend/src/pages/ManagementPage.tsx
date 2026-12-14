import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { useBlocker, useSearchParams } from 'react-router-dom'

import { listCategories, listNotebooks } from '@/api'
import { BottomNav } from '@/components/BottomNav'
import { Navbar } from '@/components/Navbar'
import { CategoryBar } from '@/features/management/CategoryBar'
import { ChangesDialog } from '@/features/management/ChangesDialog'
import { draftReducer, editKey, isBlank } from '@/features/management/draftRows'
import { MobileTransactionList } from '@/features/management/MobileTransactionList'
import { NotebookSidebar } from '@/features/management/NotebookSidebar'
import { SaveBar } from '@/features/management/SaveBar'
import { collectPending, countByNotebook, emptySaved, savedReducer } from '@/features/management/savedChanges'
import { TransactionGrid, type FocusRequest } from '@/features/management/TransactionGrid'
import { useSaveChanges } from '@/features/management/useSaveChanges'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import type { Category, Transaction } from '@/types'

// Figma: Desktop - 1 (1:3). Pick a notebook on the left and type into the grid: new rows on
// top, saved rows editable in place. Every change waits for the Save button at the
// bottom-right, which shows them in a popup and saves them all at once (or none).
export function ManagementPage() {
  const isDesktop = useIsDesktop()
  const notebooks = useQuery({ queryKey: ['notebooks'], queryFn: listNotebooks })
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories })
  const byId = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data])

  const [params, setParams] = useSearchParams()
  const selectedId = params.get('nb') ?? notebooks.data?.[0]?.id ?? null

  const [drafts, dispatch] = useReducer(draftReducer, {})
  const [saved, dispatchSaved] = useReducer(savedReducer, emptySaved)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [activeTx, setActiveTx] = useState<Transaction | null>(null) // set when the active row is a saved one
  const [focusRequest, setFocusRequest] = useState<FocusRequest>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const rows = selectedId ? (drafts[selectedId] ?? []) : []

  // Like a spreadsheet, the grid always has at least one empty row to type into. Phones have
  // no grid: their drafts are only the rows read by AI.
  useEffect(() => {
    if (isDesktop && selectedId && rows.length === 0) dispatch({ kind: 'add', notebookId: selectedId })
  }, [isDesktop, selectedId, rows.length])

  const pending = collectPending(drafts, saved, byId)
  const pendingByNotebook = countByNotebook(drafts, saved)
  const hasChanges = Object.values(pendingByNotebook).some((n) => n > 0)
  const save = useSaveChanges(dispatch, dispatchSaved)

  // Closing the tab or reloading: browsers only allow their own "Leave site?" prompt.
  useEffect(() => {
    if (!hasChanges) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasChanges])

  // Leaving the page in the app (Dashboard, Logout, ...) asks first with the changes table.
  // Switching notebook only changes ?nb=, so it isn't blocked: changes are kept per notebook.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => hasChanges && currentLocation.pathname !== nextLocation.pathname)
  const leaving = blocker.state === 'blocked'

  function onConfirmSave() {
    save.mutate(pending, {
      onSuccess: () => {
        setConfirmOpen(false)
        if (blocker.state === 'blocked') blocker.proceed()
      },
      // the rows are marked red; stay on the page to fix them
      onError: () => {
        setConfirmOpen(false)
        if (blocker.state === 'blocked') blocker.reset()
      },
    })
  }

  const editingSaved = activeTx !== null && activeKey === editKey(activeTx.id)
  const activeCategoryId = editingSaved
    ? (saved.edits[activeTx.id]?.row.categoryId ?? activeTx.category_id)
    : rows.find((r) => r.key === activeKey)?.categoryId

  // A chip click fills the focused row (new or saved), or the first empty new row when none is.
  function pickCategory(c: Category) {
    if (!selectedId) return
    if (editingSaved) {
      if (!saved.deletes[activeTx.id]) {
        dispatchSaved({ kind: 'edit', notebookId: activeTx.notebook_id, tx: activeTx, patch: { categoryId: c.id, type: c.type } })
      }
      return
    }
    const target = rows.find((r) => r.key === activeKey) ?? rows.find(isBlank)
    if (target) {
      dispatch({ kind: 'update', notebookId: selectedId, key: target.key, patch: { categoryId: c.id, type: c.type } })
      if (target.key !== activeKey) setFocusRequest({ key: target.key, field: 'topic' })
    } else {
      dispatch({ kind: 'add', notebookId: selectedId, row: { categoryId: c.id, type: c.type } })
      setFocusRequest({ key: 'last', field: 'topic' })
    }
  }

  const onActiveChange = useCallback((key: string, tx?: Transaction) => {
    setActiveKey(key)
    setActiveTx(tx ?? null)
  }, [])
  const onFocusRequest = useCallback((req: FocusRequest) => setFocusRequest(req), [])
  const resetActive = () => {
    setActiveKey(null)
    setActiveTx(null)
  }

  return (
    <div className="flex h-svh flex-col bg-white">
      <Navbar variant="member" />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <NotebookSidebar
          notebooks={notebooks.data ?? []}
          selectedIds={selectedId ? [selectedId] : []}
          pendingByNotebook={pendingByNotebook}
          onSelect={(id) => {
            resetActive()
            setParams({ nb: id })
          }}
          // A new notebook is picked right away, ready for its first rows.
          onCreated={(nb) => {
            resetActive()
            setParams({ nb: nb.id })
          }}
          // Its unsaved rows and edits go with it. If it was the open one, fall back to the first notebook.
          onDeleted={(nb) => {
            dispatch({ kind: 'drop', notebookId: nb.id })
            dispatchSaved({ kind: 'dropNotebook', notebookId: nb.id })
            if (nb.id === selectedId) {
              resetActive()
              setParams({})
            }
          }}
        />
        {!isDesktop ? (
          // Phones: cards, saved one at a time on their own page; no grid, chips or Save bar.
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            {selectedId ? (
              <MobileTransactionList
                key={selectedId}
                notebookId={selectedId}
                categories={categories.data ?? []}
                drafts={rows}
                dispatch={dispatch}
                saving={save.isPending}
                // the zone's Save: only its rows, all or nothing (a bad row comes back red)
                onSaveDrafts={(ready) =>
                  save.mutate({ creates: ready.map((row) => ({ notebookId: selectedId, row })), updates: [], deletes: [], notReady: 0, total: ready.length })
                }
              />
            ) : (
              <p className="p-8 text-neutral-400">{notebooks.isPending ? 'Loading…' : 'No notebooks yet. Tap the bar above to add one.'}</p>
            )}
          </main>
        ) : (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <CategoryBar
              categories={categories.data ?? []}
              selectedIds={activeCategoryId ? [activeCategoryId] : []}
              onPick={pickCategory}
            />
            {selectedId ? (
              <TransactionGrid
                key={selectedId}
                notebookId={selectedId}
                rows={rows}
                dispatch={dispatch}
                saved={saved}
                dispatchSaved={dispatchSaved}
                categories={categories.data ?? []}
                activeKey={activeKey}
                onActiveChange={onActiveChange}
                focusRequest={focusRequest}
                onFocusRequest={onFocusRequest}
              />
            ) : (
              <p className="p-8 text-neutral-400">{notebooks.isPending ? 'Loading…' : 'No notebooks yet. Add one with the + button.'}</p>
            )}
          </main>
        )}
      </div>
      <BottomNav />

      {isDesktop && (
        <SaveBar
          pending={pending}
          busy={save.isPending}
          onSave={() => {
            // show what's missing on the new rows that won't be sent
            for (const id of Object.keys(drafts)) dispatch({ kind: 'touchAll', notebookId: id })
            setConfirmOpen(true)
          }}
        />
      )}
      <ChangesDialog
        open={confirmOpen || leaving}
        mode={leaving ? 'leave' : 'save'}
        pending={pending}
        notebooks={notebooks.data ?? []}
        categories={categories.data ?? []}
        busy={save.isPending}
        onSave={onConfirmSave}
        onStay={() => {
          setConfirmOpen(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        onDiscard={() => {
          dispatchSaved({ kind: 'clearAll' })
          for (const id of Object.keys(drafts)) dispatch({ kind: 'drop', notebookId: id })
          if (blocker.state === 'blocked') blocker.proceed()
        }}
      />
    </div>
  )
}
