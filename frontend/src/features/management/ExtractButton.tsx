import { useMutation } from '@tanstack/react-query'
import { Camera, FileText, ImageUp, Loader2, Paperclip, Sparkles, X } from 'lucide-react'
import { useRef, useState, type ClipboardEvent, type Dispatch, type DragEvent, type RefObject } from 'react'
import { toast } from 'sonner'

import { extractTransactions } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton, FormError } from '@/features/auth/AuthInputs'
import { shrinkImage } from '@/lib/image'
import type { ImportResult } from '@/types'

import { fromImport, type DraftAction } from './draftRows'
import { SkippedRowsDialog } from './SkippedRowsDialog'

const MAX_TEXT = 5000 // handler maxExtractTextLen
const MAX_BYTES = 4 * 1024 * 1024 // handler maxExtractBytes
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf'
const EACH_ITEM_KEY = 'readWithAI.eachItem' // localStorage

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The desktop toolbar's Read with AI button, which opens ExtractDialog. */
export function ExtractButton({ notebookId, dispatch }: { notebookId: string; dispatch: Dispatch<DraftAction> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} title="Add rows from a note, a picture of a receipt or slip, or a PDF">
        <Sparkles /> Read with AI
      </Button>
      <ExtractDialog open={open} onOpenChange={setOpen} notebookId={notebookId} dispatch={dispatch} />
    </>
  )
}

/**
 * Read with AI: type or paste a note ("ข้าวมันไก่ 50, BTS 44 เมื่อวาน"), or give a picture of a
 * receipt or transfer slip, or a PDF, and the AI's rows become new rows of the open notebook,
 * like an import (desktop's grid, the phone's new-rows zone). Nothing is saved until Save, so
 * every row can be checked first: the AI can misread.
 */
export function ExtractDialog({
  open,
  onOpenChange,
  notebookId,
  dispatch,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  notebookId: string
  dispatch: Dispatch<DraftAction>
}) {
  const [text, setText] = useState('')
  // the file and, for a picture, an object URL of it for the thumbnail (made when picked,
  // revoked when replaced or removed)
  const [picked, setPicked] = useState<{ file: File; preview: string | null } | null>(null)
  const file = picked?.file ?? null
  function setFile(f: File | null) {
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    setPicked(f ? { file: f, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : null } : null)
  }
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false) // a file is dragged over the popup
  const [skipped, setSkipped] = useState<{ errors: ImportResult['errors']; added: number } | null>(null)
  // a receipt as a row per item, or one row for its total; remembered for next time
  const [eachItem, setEachItem] = useState(() => localStorage.getItem(EACH_ITEM_KEY) === 'true')

  const read = useMutation({
    mutationFn: async () => {
      const sent = file && (await shrinkImage(file))
      if (sent && sent.size > MAX_BYTES) throw new Error('The file must be at most 4 MB.')
      return extractTransactions(notebookId, { text, file: sent, eachItem })
    },
    onSuccess: (res) => {
      if (!res.items.length && !res.errors.length) {
        setError('No transactions found in it. Try a clearer picture, or write the amount in the note.')
        return
      }
      if (res.items.length) {
        dispatch({ kind: 'addMany', notebookId, rows: res.items.map(fromImport) })
        const warned = res.items.filter((it) => it.warnings.length).length
        toast.success(
          `Added ${plural(res.items.length, 'row')} read by AI. Check them and Save.` +
            (warned ? ` ${plural(warned, 'row')} need${warned === 1 ? 's' : ''} a category (amber).` : ''),
        )
      }
      if (res.errors.length) setSkipped({ errors: res.errors, added: res.items.length })
      onOpenChange(false)
      setText('')
      setFile(null)
    },
    onError: (err) => setError(err instanceof Error ? err.message : String(err)),
  })

  const ready = (text.trim() !== '' || file !== null) && !read.isPending
  function submit() {
    if (!ready) return
    setError(null)
    read.mutate()
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (read.isPending) return
          onOpenChange(o)
          setDragging(false)
        }}
      >
        <DialogContent className="max-w-[min(720px,calc(100%-32px))] border-2 border-black">
          <form
            className="relative flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            // a file dropped anywhere in the popup is taken as the file
            onDragOver={(e: DragEvent) => {
              if (!e.dataTransfer.types.includes('Files')) return // dragged text goes into the note as usual
              e.preventDefault()
              e.dataTransfer.dropEffect = read.isPending ? 'none' : 'copy'
              if (!read.isPending) setDragging(true)
            }}
            onDragLeave={(e: DragEvent) => {
              // leaving a child for another child fires too: only off when the pointer is outside the form
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
            }}
            onDrop={(e: DragEvent) => {
              if (!e.dataTransfer.types.includes('Files')) return
              e.preventDefault()
              setDragging(false)
              const dropped = e.dataTransfer.files[0]
              if (dropped && !read.isPending) {
                setFile(dropped)
                setError(null)
              }
            }}
            // a picture pasted anywhere in the popup is taken as the file
            onPaste={(e: ClipboardEvent) => {
              const pasted = [...e.clipboardData.files].find((f) => f.type.startsWith('image/') || f.type === 'application/pdf')
              if (pasted) {
                e.preventDefault()
                setFile(pasted)
                setError(null)
              }
            }}
          >
            <DialogTitle className="select-none pr-10 text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
              Read with AI
            </DialogTitle>
            <DialogDescription className="text-base text-black">
              Write what you spent or received, or add a picture of a receipt or transfer slip, or a PDF. The rows it
              finds are added as new rows for you to check before Save.
            </DialogDescription>

            <label className="w-full">
              <span className="sr-only">Note</span>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    submit()
                  }
                }}
                maxLength={MAX_TEXT}
                rows={4}
                autoFocus
                disabled={read.isPending}
                placeholder={'e.g. ข้าวมันไก่ 50, BTS 44 เมื่อวาน\nSalary 30,000 on 1 Dec'}
                className="w-full resize-y border-2 border-black px-3 py-2 text-base text-black outline-none placeholder:text-placeholder focus-visible:shadow-[4px_4px_0_0_var(--color-lime)]"
              />
            </label>

            <FilePicker
              picked={picked}
              disabled={read.isPending}
              onChange={(f) => {
                setFile(f)
                setError(null)
              }}
            />

            <label className="flex cursor-pointer select-none items-center gap-2.5 text-base text-black">
              <input
                type="checkbox"
                checked={eachItem}
                disabled={read.isPending}
                onChange={(e) => {
                  setEachItem(e.target.checked)
                  localStorage.setItem(EACH_ITEM_KEY, String(e.target.checked))
                }}
                className="size-5 shrink-0 accent-black"
              />
              <span>
                Each item on a receipt as its own row
                <span className="block text-xs text-neutral-500">Off: one row for the receipt's total</span>
              </span>
            </label>

            <p className="text-xs text-neutral-500">
              What you send here goes to Google Gemini to be read. On the free tier Google may keep it to improve its
              AI, so leave out what you don't want to share, such as account numbers.<span className="hidden md:inline"> Ctrl+Enter reads.</span>
            </p>
            <FormError message={error} />

            <AuthButton type="submit" disabled={!ready} className="w-auto px-6">
              {read.isPending ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="size-6 animate-spin" /> Reading…
                </span>
              ) : (
                'Read'
              )}
            </AuthButton>

            {dragging && (
              <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-2 border-4 border-dashed border-black bg-lime/90 text-2xl font-bold text-black">
                <Paperclip className="size-10" />
                Drop to add the file
              </div>
            )}
          </form>
        </DialogContent>
      </Dialog>

      <SkippedRowsDialog
        open={skipped !== null}
        title="Rows not added"
        rowLabel="#"
        description={
          skipped &&
          `${skipped.added > 0 ? `${plural(skipped.added, 'row')} ${skipped.added === 1 ? 'was' : 'were'} added. ` : ''}` +
            `The AI read ${plural(skipped.errors.length, 'more row')} that ${skipped.errors.length === 1 ? "doesn't" : "don't"} pass the checks. Type ${skipped.errors.length === 1 ? 'it' : 'them'} in, or try again with a clearer picture.`
        }
        errors={skipped?.errors ?? []}
        onClose={() => setSkipped(null)}
      />
    </>
  )
}

/** A drop zone that also opens the file chooser; shows the chosen file with a × to remove it. */
function FilePicker({
  picked,
  disabled,
  onChange,
}: {
  picked: { file: File; preview: string | null } | null
  disabled: boolean
  onChange: (f: File | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  if (picked) {
    return (
      <div className="flex w-full items-center gap-3 border-2 border-black px-3 py-2">
        {picked.preview ? (
          <img src={picked.preview} alt="" className="size-14 shrink-0 border border-neutral-300 object-cover" />
        ) : (
          <FileText className="size-8 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{picked.file.name}</p>
          <p className="text-xs text-neutral-500">{formatSize(picked.file.size)}</p>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          disabled={disabled}
          aria-label="Remove file"
          className="shrink-0 p-1 hover:opacity-60 disabled:opacity-40"
        >
          <X className="size-5" />
        </button>
      </div>
    )
  }

  const fileInput = (ref: RefObject<HTMLInputElement | null>, capture?: boolean) => (
    <input
      ref={ref}
      type="file"
      accept={capture ? 'image/*' : ACCEPT}
      // the back camera straight away (phones); desktop browsers ignore it
      capture={capture ? 'environment' : undefined}
      className="hidden"
      onChange={(e) => {
        const picked = e.target.files?.[0]
        e.target.value = '' // so picking the same file again still fires onChange
        if (picked) onChange(picked)
      }}
    />
  )

  return (
    <>
      {/* desktop: a drop zone with a link to the file chooser */}
      <div className="hidden w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 border-2 border-dashed border-neutral-400 px-3 py-5 text-sm text-neutral-600 md:flex">
        <Paperclip className="size-4" />
        Drop a picture or PDF anywhere on this popup, paste one, or
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="font-medium text-black underline underline-offset-4 hover:text-lime-text"
        >
          choose a file
        </button>
      </div>

      {/* phones: two big buttons, the camera for a receipt or the gallery / files for a slip */}
      <div className="grid w-full grid-cols-2 gap-3 md:hidden">
        <button type="button" onClick={() => cameraRef.current?.click()} disabled={disabled} className={phoneButton}>
          <Camera aria-hidden className="size-7" />
          Take a photo
        </button>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={disabled} className={phoneButton}>
          <ImageUp aria-hidden className="size-7" />
          Picture or PDF
        </button>
      </div>

      {fileInput(inputRef)}
      {fileInput(cameraRef, true)}
    </>
  )
}

const phoneButton =
  'flex h-24 flex-col items-center justify-center gap-1.5 border-2 border-dashed border-neutral-500 bg-white text-sm font-medium text-black active:border-solid active:border-black active:bg-lime/20 disabled:opacity-40'

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
