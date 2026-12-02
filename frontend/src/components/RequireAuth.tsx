import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'

import { getMe, isUnauthorized, ME_KEY } from '@/api'

// Pages behind login. GET /users/me answers 401 when the cookie is missing, expired or its
// user was deleted; then go to /login. App.tsx refetches this query after any other 401, so
// a session that runs out mid-use lands on /login too.
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useQuery({ queryKey: ME_KEY, queryFn: getMe, retry: false, staleTime: Infinity })

  if (me.isSuccess) return children
  if (me.isError && isUnauthorized(me.error)) return <Navigate to="/login" replace />
  return (
    <div className="flex h-dvh select-none items-center justify-center gap-2 text-neutral-500">
      {me.isError ? (
        <>
          {me.error.message}.{' '}
          <button type="button" onClick={() => void me.refetch()} className="text-black underline underline-offset-4">
            Try again
          </button>
        </>
      ) : (
        <Loader2 className="size-5 animate-spin" aria-label="Loading" />
      )}
    </div>
  )
}
