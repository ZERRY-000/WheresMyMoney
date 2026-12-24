import { NavLink } from 'react-router-dom'

import { LogoMark } from '@/components/LogoMark'
import { cn } from '@/lib/utils'

// Figma: navbar-no-reg (guest) and navbar-reg (member). 50px tall.
const item =
  'flex h-full items-center px-3 text-sm font-light text-white transition-colors hover:bg-white/10 sm:px-8 sm:text-base'
const active = ({ isActive }: { isActive: boolean }) => cn(item, isActive && 'underline underline-offset-4')

export function Navbar({ variant }: { variant: 'guest' | 'member' }) {
  return (
    <header className="flex h-[50px] shrink-0 select-none items-center justify-between bg-ink pl-4 pr-3 sm:pl-[26px] sm:pr-[18px]">
      {/* The landing page shows the name big in its hero, so the guest bar shows only the logo. */}
      <span className="flex items-center gap-2.5 text-2xl font-light text-white">
        <LogoMark className="size-6 shrink-0" />
        {variant === 'member' && 'WheresMyMoney'}
      </span>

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
        // phones get these as icons in BottomNav
        <nav className="ml-auto hidden h-full md:flex">
          <NavLink to="/management" className={active}>
            Management
          </NavLink>
          <NavLink to="/dashboard" className={active}>
            Dashboard
          </NavLink>
          <NavLink to="/account" className={active}>
            Account
          </NavLink>
          {/* a route (pages/LogoutPage), so Management can ask about unsaved changes before it runs */}
          <NavLink to="/logout" className={item}>
            Logout
          </NavLink>
        </nav>
      )}
    </header>
  )
}
