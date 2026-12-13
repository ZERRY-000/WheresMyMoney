import { useQuery } from '@tanstack/react-query'
import { Loader2, LogOut } from 'lucide-react'
import { Link } from 'react-router-dom'

import { getMe, GOOGLE_LOGIN_ENABLED, ME_KEY } from '@/api'
import { BottomNav } from '@/components/BottomNav'
import { Navbar } from '@/components/Navbar'
import { DeleteAccountSection } from '@/features/account/DeleteAccountSection'
import { GoogleSection } from '@/features/account/GoogleSection'
import { PasswordForm } from '@/features/account/PasswordForm'
import { ProfileForm } from '@/features/account/ProfileForm'

// Not drafted. Profile, password, Google and delete in one centred column. RequireAuth has already
// loaded /users/me, so the forms start from the cached user. On phones the Navbar has no
// Logout, so it is at the end of this page.
export function AccountPage() {
  const me = useQuery({ queryKey: ME_KEY, queryFn: getMe })

  return (
    <div className="flex min-h-svh flex-col bg-paper">
      <Navbar variant="member" />
      <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-8 px-4 py-10">
        <h1 className="select-none text-[32px] leading-[42px] text-black [text-shadow:3px_3px_0_var(--color-lime)]">
          Account
        </h1>
        {me.data ? (
          <>
            {/* keyed by id so another user's data never fills this form */}
            <ProfileForm key={me.data.id} user={me.data} />
            {/* a user who signed up with Google has no password yet: the form sets one */}
            <PasswordForm hasPassword={me.data.has_password} />
            {GOOGLE_LOGIN_ENABLED && <GoogleSection user={me.data} />}
            <DeleteAccountSection user={me.data} />
          </>
        ) : (
          <div className="flex justify-center text-neutral-500">
            {me.isError ? me.error.message : <Loader2 className="size-5 animate-spin" aria-label="Loading" />}
          </div>
        )}
        {/* a route (pages/LogoutPage), like the desktop Navbar's Logout */}
        <Link
          to="/logout"
          className="flex h-12 select-none items-center justify-center gap-2 border-2 border-black bg-white text-lg text-black md:hidden"
        >
          <LogOut aria-hidden className="size-5" />
          Logout
        </Link>
      </main>
      <BottomNav />
    </div>
  )
}
