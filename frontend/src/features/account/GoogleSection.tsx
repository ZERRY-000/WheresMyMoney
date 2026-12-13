import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { GOOGLE_LINK_URL } from '@/api'
import { FormError } from '@/features/auth/AuthInputs'
import { GoogleButton } from '@/features/auth/GoogleButton'
import { googleErrorMessage } from '@/features/auth/googleErrors'
import type { User } from '@/types'

import { AccountSection } from './AccountSection'

// Not drafted. Connect a Google account so the user can log in with it too. The link leaves
// the app for Google and comes back as /account?google=linked or /account?error=<code>.
// A Google sign-in whose email already has an account takes that account back when Google
// owns the email (Gmail, Workspace) and lands here as /account?google=reclaimed: its password
// is gone, so the note says why and the password form above sets a new one. Other emails are
// refused and linked from here (the app doesn't verify emails at register).
export function GoogleSection({ user }: { user: User }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [error] = useState(() => googleErrorMessage(searchParams.get('error')))
  // read once, like error, before the effect drops the query
  const [reclaimed] = useState(() => searchParams.get('google') === 'reclaimed')

  useEffect(() => {
    if (searchParams.get('google') === 'linked') {
      toast.success('Google account connected', { id: 'google-linked' }) // id: once, even if the effect runs twice
    }
    // drop the query so a reload doesn't show it again
    if (searchParams.has('google') || searchParams.has('error')) setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  return (
    <AccountSection title="Google">
      {user.google_linked ? (
        <p className="text-neutral-700">
          Connected. You can log in with Google
          {user.has_password ? ' or with your email and password.' : '.'}
        </p>
      ) : (
        <>
          <p className="text-neutral-700">Connect a Google account to log in with it too.</p>
          <GoogleButton href={GOOGLE_LINK_URL} label="Connect Google" />
        </>
      )}
      {reclaimed && (
        <p role="status" className="border-2 border-black bg-lime px-3 py-2 text-black">
          Google confirmed this email is yours, so this account is now linked to your Google
          account. Its old password was removed and every other session was logged out. Set a
          new password above if you want to log in with your email too.
        </p>
      )}
      <FormError message={error} />
    </AccountSection>
  )
}
