import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ApiError, changePassword } from '@/api'
import { AuthButton, FormError } from '@/features/auth/AuthInputs'

import { AccountField, AccountSection } from './AccountSection'

const LENGTH_ERROR = 'Password must be 8-72 characters'

// The backend's limit is bcrypt's 72 bytes, so a Thai or emoji password hits it sooner
// than 72 characters; count bytes for the top end, the same as the server.
const tooLong = (s: string) => new TextEncoder().encode(s).length > 72

type FieldErrors = { current?: string; next?: string; confirm?: string }

// Current, new and confirm. Checked here first so the usual mistakes show at once under
// their field; the backend checks again (400) and answers 403 on a wrong current password.
// Tokens issued before the change stay valid, so this session stays logged in.
export function PasswordForm() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})

  const save = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      setCurrent('')
      setNext('')
      setConfirm('')
      toast.success('Password changed')
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) setErrors({ current: err.message })
    },
  })

  const err = save.error
  const formError = err && !(err instanceof ApiError && err.status === 403) ? err.message : null

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (save.isPending) return
    const found: FieldErrors = {}
    if (current === '') found.current = 'Enter your current password'
    if (next.length < 8 || tooLong(next)) found.next = LENGTH_ERROR
    if (confirm !== next) found.confirm = "Passwords don't match"
    setErrors(found)
    save.reset()
    if (Object.keys(found).length === 0) save.mutate({ current_password: current, new_password: next })
  }

  // Typing in a field clears its own error and the server's answer.
  function edit(field: keyof FieldErrors, set: (v: string) => void) {
    return (e: { target: { value: string } }) => {
      set(e.target.value)
      setErrors((old) => ({ ...old, [field]: undefined }))
      save.reset()
    }
  }

  return (
    <AccountSection title="Password">
      <form onSubmit={onSubmit} noValidate className="flex flex-col items-start gap-4">
        <AccountField
          label="Current password"
          password
          name="current_password"
          autoComplete="current-password"
          value={current}
          error={errors.current}
          onChange={edit('current', setCurrent)}
        />
        <AccountField
          label="New password"
          password
          name="new_password"
          autoComplete="new-password"
          value={next}
          error={errors.next}
          onChange={edit('next', setNext)}
        />
        <AccountField
          label="Confirm password"
          password
          name="confirm_password"
          autoComplete="new-password"
          value={confirm}
          error={errors.confirm}
          onChange={edit('confirm', setConfirm)}
        />
        <FormError message={formError} />
        <AuthButton type="submit" disabled={save.isPending}>
          Change
        </AuthButton>
      </form>
    </AccountSection>
  )
}
