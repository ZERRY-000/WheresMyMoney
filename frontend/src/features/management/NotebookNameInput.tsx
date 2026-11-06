import { useRef, useState, type ReactNode } from 'react'

// The name field of the sidebar, shared by the "+" bar (create) and the pencil (rename).
// Enter or focus leaving the box commits the trimmed name; a blank name or Escape cancels.
export function NotebookNameInput({
  initialName = '',
  pending,
  selectOnFocus = false,
  onCommit,
  onCancel,
  trailing,
}: {
  initialName?: string
  pending: boolean
  /** Select the whole name on focus, so typing replaces it (rename). */
  selectOnFocus?: boolean
  onCommit: (trimmed: string) => void
  onCancel: () => void
  /** Buttons after the input, inside the box. Focus moving onto them doesn't commit. */
  trailing?: ReactNode
}) {
  const [name, setName] = useState(initialName)
  // Set by Escape, so a blur that may fire as the field goes away doesn't commit.
  const cancelled = useRef(false)

  function commit() {
    if (cancelled.current || pending) return
    const trimmed = name.trim()
    if (trimmed) onCommit(trimmed)
    else onCancel()
  }

  return (
    // Blur is watched on the box, so tabbing from the input to a trailing button keeps it open.
    <div
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) commit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          cancelled.current = true
          onCancel()
        }
      }}
      className="flex h-10 w-48 shrink-0 items-center bg-sprout md:w-full"
    >
      <input
        aria-label="Notebook name"
        placeholder="enter notebook name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => selectOnFocus && e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
        readOnly={pending}
        maxLength={100}
        autoComplete="off"
        autoFocus
        className="h-full min-w-0 flex-1 bg-transparent px-4 text-sm font-medium text-moss outline-none placeholder:text-moss read-only:opacity-70"
      />
      {trailing}
    </div>
  )
}
