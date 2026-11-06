import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { AuthButton, PasswordInput, SwitchLink, UnderlineInput } from '@/features/auth/AuthInputs'
import { AuthLayout } from '@/features/auth/AuthLayout'

// Figma: Desktop - 2 (1:81), with the Register form on the right.
export function LandingPage() {
  const navigate = useNavigate()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    // Mockup: no backend call yet (POST /auth/register later).
    navigate('/management')
  }

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} className="flex w-full max-w-[480px] flex-col items-center gap-2.5">
        <h2 className="w-full select-none text-[28px] font-bold text-black">Register</h2>
        <UnderlineInput type="email" name="email" placeholder="Email" autoComplete="email" required />
        <UnderlineInput name="username" placeholder="Username" autoComplete="username" required />
        <PasswordInput name="password" placeholder="Password" autoComplete="new-password" required />
        {/* The draft says "Sign-in"; this form signs up. */}
        <AuthButton type="submit">Sign up</AuthButton>
        <SwitchLink text="Already have an account?" to="/login" label="Login" />
      </form>
    </AuthLayout>
  )
}
