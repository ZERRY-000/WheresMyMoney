import { NavLink, useNavigate } from 'react-router-dom'

import { cn } from '@/lib/utils'

// Figma: navbar-no-reg (guest) and navbar-reg (member). 50px tall.
const item =
  'flex h-full items-center px-3 text-sm font-light text-white transition-colors hover:bg-white/10 sm:px-8 sm:text-base'

export function Navbar({ variant }: { variant: 'guest' | 'member' }) {
  const navigate = useNavigate()

  return (
    <header className="flex h-[50px] shrink-0 select-none items-center justify-between bg-ink pl-4 pr-3 sm:pl-[26px] sm:pr-[18px]">
      {/* The landing page shows the name big in its hero, so the guest bar leaves it out (as in the draft). */}
      <span className="hidden text-2xl font-light text-white sm:inline">{variant === 'member' ? 'WheresMyMoney' : ''}</span>

      {variant === 'guest' ? (
        <nav className="flex h-full">
          {/* The login form isn't drafted yet; both links go to the register form for now. */}
          <a href="#auth" className={item}>
            Login
          </a>
          <a href="#auth" className={item}>
            Register
          </a>
        </nav>
      ) : (
        <div className="ml-auto flex h-full items-center gap-2 sm:gap-4">
          <nav className="flex h-full">
            <NavLink to="/management" className={({ isActive }) => cn(item, isActive && 'underline underline-offset-4')}>
              Management
            </NavLink>
            <span className={cn(item, 'cursor-not-allowed opacity-40 hover:bg-transparent')} title="Not drafted yet">
              Dashboard
            </span>
            <button type="button" className={item} onClick={() => navigate('/')}>
              Logout
            </button>
          </nav>
          <div aria-label="Profile" className="size-[34px] shrink-0 bg-[#d9d9d9] sm:size-[42px]" />
        </div>
      )}
    </header>
  )
}
