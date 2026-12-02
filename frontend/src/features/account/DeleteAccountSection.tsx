import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { deleteMe, logout } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AuthButton, FormError, UnderlineInput } from '@/features/auth/AuthInputs'
import type { User } from '@/types'

import { AccountSection } from './AccountSection'

// AuthButton in red, with the light red shadow of the delete dialogs.
const redButton =
  'w-auto self-start bg-red-600 px-5 shadow-[6px_6px_0_0_var(--color-red-300)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black active:shadow-[3px_3px_0_0_var(--color-red-300)] disabled:cursor-not-allowed disabled:opacity-50'

// The danger zone. The button only opens the dialog; deleting needs the email typed there.
export function DeleteAccountSection({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  return (
    <AccountSection title="Delete account" danger>
      <p className="text-base text-black">
        Deletes your account with all its notebooks, categories and transactions. There is no undo.
      </p>
      <AuthButton type="button" onClick={() => setOpen(true)} className={redButton}>
        Delete account
      </AuthButton>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[480px] border-2 border-black">
          {/* Radix unmounts the content on close, so each open starts with an empty field. */}
          {open && <ConfirmDelete user={user} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </AccountSection>
  )
}

function ConfirmDelete({ user, onClose }: { user: User; onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')

  const remove = useMutation({
    mutationFn: deleteMe,
    onSuccess: async () => {
      // The token already stops working (the user is gone); this clears the cookie too.
      await logout().catch(() => {})
      queryClient.clear() // nothing of this user stays cached
      navigate('/login', { replace: true })
      toast.success('Account deleted')
    },
  })

  // emails are stored lowercase, so match the way register normalises them
  const matches = typed.trim().toLowerCase() === user.email
  const canDelete = matches && !remove.isPending

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (canDelete) remove.mutate()
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col items-start gap-4 px-6 pb-8 pt-6 sm:px-10">
      <DialogTitle className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-red-200)]">
        Delete account
      </DialogTitle>

      <DialogDescription className="pr-8 text-base text-black">
        Your account and all its notebooks, categories and transactions will be deleted. There is no undo.
        <span className="mt-2 block">
          Type <span className="font-medium">{user.email}</span> to confirm.
        </span>
      </DialogDescription>

      <UnderlineInput
        type="email"
        name="confirm_email"
        placeholder="Email to confirm"
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          remove.reset()
        }}
      />

      <FormError message={remove.error?.message ?? null} />

      <div className="mt-2 flex flex-wrap gap-4">
        {/* Focus starts on Cancel, as in the other delete dialogs. */}
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mt-1 h-[54px] w-[140px] select-none border-2 border-black bg-white text-2xl text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Cancel
        </button>
        <AuthButton type="submit" disabled={!canDelete} className={redButton}>
          Delete account
        </AuthButton>
      </div>
    </form>
  )
}
