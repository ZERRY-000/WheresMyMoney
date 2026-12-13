import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { GOOGLE_LOGIN_ENABLED, GOOGLE_LOGIN_URL, login, register } from '@/api'
import { AuthButton, FormError, PasswordInput, SwitchLink, UnderlineInput } from '@/features/auth/AuthInputs'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { GoogleButton, OrDivider } from '@/features/auth/GoogleButton'

// Figma: Desktop - 2 (1:81), with the Register form on the right.
export function LandingPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Register, then log in with the same email and password so the user lands signed in.
  // The backend checks the fields (8-72 character password, a bare email, 409 when taken)
  // and its message is shown as is.
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email'))
    const password = String(form.get('password'))
    setPending(true)
    setError(null)
    try {
      await register({ username: String(form.get('username')).trim(), email, password })
      await login({ email, password })
      queryClient.clear()
      navigate('/management')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPending(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} className="flex w-full max-w-[480px] flex-col items-center gap-2.5">
        <h2 className="w-full select-none text-[28px] font-bold text-black">Register</h2>
        <UnderlineInput type="email" name="email" placeholder="Email" autoComplete="email" required />
        <UnderlineInput name="username" placeholder="Username" autoComplete="username" required />
        <PasswordInput
          name="password"
          placeholder="Password"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          required
        />
        <FormError message={error} />
        {/* The draft says "Sign-in"; this form signs up. */}
        <AuthButton type="submit" disabled={pending}>
          Sign up
        </AuthButton>
        {/* the same route as Sign in: a new Google account signs up, a known one logs in */}
        {GOOGLE_LOGIN_ENABLED && (
          <>
            <OrDivider />
            <GoogleButton href={GOOGLE_LOGIN_URL} label="Sign up with Google" />
          </>
        )}
        <SwitchLink text="Already have an account?" to="/login" label="Login" />
      </form>
    </AuthLayout>
  )
}
