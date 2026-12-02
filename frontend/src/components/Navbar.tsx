import { useQueryClient } from '@tanstack/react-query'
import { NavLink, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { logout } from '@/api'
import { cn } from '@/lib/utils'

// Figma: navbar-no-reg (guest) and navbar-reg (member). 50px tall.
const item =
  'flex h-full items-center px-3 text-sm font-light text-white transition-colors hover:bg-white/10 sm:px-8 sm:text-base'
const active = ({ isActive }: { isActive: boolean }) => cn(item, isActive && 'underline underline-offset-4')

export function Navbar({ variant }: { variant: 'guest' | 'member' }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Clears the cookie, then every cached query so the next user starts empty.
  async function onLogout() {
    try {
      await logout()
    } catch (err) {
      toast.error(`Couldn't log out: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    queryClient.clear()
    navigate('/login')
  }

  return (
    <header className="flex h-[50px] shrink-0 select-none items-center justify-between bg-ink pl-4 pr-3 sm:pl-[26px] sm:pr-[18px]">
      {/* The landing page shows the name big in its hero, so the guest bar leaves it out (as in the draft). */}
      <span className="hidden text-2xl font-light text-white sm:inline">{variant === 'member' ? 'WheresMyMoney' : ''}</span>

      {variant === 'guest' ? (
        <nav className="flex h-full">
          {/* Register is the landing page itself. */}
          <NavLink to="/login" className={active}>
            Login
          </NavLink>
          <NavLink to="/" end className={active}>
            Register
          </NavLink>
        </nav>
      ) : (
        <div className="ml-auto flex h-full items-center gap-2 sm:gap-4">
          <nav className="flex h-full">
            <NavLink to="/management" className={active}>
              Management
            </NavLink>
            <NavLink to="/dashboard" className={active}>
              Dashboard
            </NavLink>
            <button type="button" className={item} onClick={() => void onLogout()}>
              Logout
            </button>
          </nav>
          <div aria-label="Profile" className="size-[34px] shrink-0 bg-[#d9d9d9] sm:size-[42px]" />
        </div>
      )}
    </header>
  )
}
