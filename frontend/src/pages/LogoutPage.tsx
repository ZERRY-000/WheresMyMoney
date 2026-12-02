import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { logout } from '@/api'

// /logout: the Navbar's Logout is a link here, so a page with unsaved changes (Management)
// gets to ask before it happens. Clears the cookie, then every cached query so the next
// user starts empty, then goes to /login.
export function LogoutPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const started = useRef(false) // StrictMode runs effects twice in dev; log out once

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      try {
        await logout()
      } catch (err) {
        toast.error(`Couldn't log out: ${err instanceof Error ? err.message : String(err)}`)
      }
      queryClient.clear()
      navigate('/login', { replace: true })
    })()
  }, [navigate, queryClient])

  return (
    <div className="flex h-dvh select-none items-center justify-center text-neutral-500">
      <Loader2 className="size-5 animate-spin" aria-label="Logging out" />
    </div>
  )
}
