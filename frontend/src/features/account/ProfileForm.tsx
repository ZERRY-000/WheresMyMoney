import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ApiError, ME_KEY, updateMe } from '@/api'
import { AuthButton, FormError } from '@/features/auth/AuthInputs'
import type { User } from '@/types'

import { AccountField, AccountSection } from './AccountSection'

// Username and email, starting from GET /users/me. Save sends only what changed, and the
// answer replaces the cached user, so the rest of the app sees the new name at once.
export function ProfileForm({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const [username, setUsername] = useState(user.username)
  const [email, setEmail] = useState(user.email)

  const save = useMutation({
    mutationFn: updateMe,
    onSuccess: (saved) => {
      queryClient.setQueryData(ME_KEY, saved)
      // the backend lowercases the email; show what it stored
      setUsername(saved.username)
      setEmail(saved.email)
      toast.success('Saved')
    },
  })

  // Normalised like register (LandingPage trims the username, the backend lowercases the email),
  // so typing a space or a capital alone isn't a change.
  const changes: { username?: string; email?: string } = {}
  if (username.trim() !== user.username) changes.username = username.trim()
  if (email.trim().toLowerCase() !== user.email) changes.email = email.trim().toLowerCase()
  const changed = Object.keys(changes).length > 0

  // 409 belongs to the email; any other failure (a 400 on either field, a 500) goes under the form.
  const err = save.error
  const emailError = err instanceof ApiError && err.status === 409 ? err.message : null
  const formError = err && !emailError ? err.message : null

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (changed && !save.isPending) save.mutate(changes)
  }

  return (
    <AccountSection title="Profile">
      <form onSubmit={onSubmit} noValidate className="flex flex-col items-start gap-4">
        <AccountField
          label="Username"
          name="username"
          autoComplete="username"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value)
            save.reset()
          }}
        />
        <AccountField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          error={emailError}
          onChange={(e) => {
            setEmail(e.target.value)
            save.reset()
          }}
        />
        <FormError message={formError} />
        <AuthButton
          type="submit"
          disabled={!changed || save.isPending}
          className={save.isPending ? undefined : 'disabled:cursor-not-allowed'}
        >
          Save
        </AuthButton>
      </form>
    </AccountSection>
  )
}
