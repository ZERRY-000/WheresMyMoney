import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { AuthButton, PasswordInput, SwitchLink, UnderlineInput } from '@/features/auth/AuthInputs'
import { AuthLayout } from '@/features/auth/AuthLayout'

// Not drafted on its own: the Register layout (1:81) with a Login form.
export function LoginPage() {
  const navigate = useNavigate()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    // Mockup: no backend call yet (POST /auth/login later).
    navigate('/dashboard')
  }

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} className="flex w-full max-w-[480px] flex-col items-center gap-2.5">
        <h2 className="w-full select-none text-[28px] font-bold text-black">Login</h2>
        <UnderlineInput type="email" name="email" placeholder="Email" autoComplete="email" required />
        <PasswordInput name="password" placeholder="Password" autoComplete="current-password" required />
        <AuthButton type="submit">Sign in</AuthButton>
        <SwitchLink text="No account yet?" to="/" label="Register" />
      </form>
    </AuthLayout>
  )
}
