import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { login } from '@/api'
import { AuthButton, FormError, PasswordInput, SwitchLink, UnderlineInput } from '@/features/auth/AuthInputs'
import { AuthLayout } from '@/features/auth/AuthLayout'

// Not drafted on its own: the Register layout (1:81) with a Login form.
export function LoginPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Not a useMutation on purpose: App.tsx treats a mutation's 401 as "session expired",
  // but here a 401 only means a wrong password.
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setPending(true)
    setError(null)
    try {
      await login({ email: String(form.get('email')), password: String(form.get('password')) })
      queryClient.clear() // drop anything cached for a previous user
      navigate('/management') // the first page after login, same as after register
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPending(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} className="flex w-full max-w-[480px] flex-col items-center gap-2.5">
        <h2 className="w-full select-none text-[28px] font-bold text-black">Login</h2>
        <UnderlineInput type="email" name="email" placeholder="Email" autoComplete="email" required />
        <PasswordInput name="password" placeholder="Password" autoComplete="current-password" required />
        <FormError message={error} />
        <AuthButton type="submit" disabled={pending}>
          Sign in
        </AuthButton>
        <SwitchLink text="No account yet?" to="/" label="Register" />
      </form>
    </AuthLayout>
  )
}
