import { ChartPie, CircleUser, NotebookPen, ReceiptText, type LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { cn } from '@/lib/utils'

// Phones only: the member pages' links as four icons along the bottom (the Navbar keeps
// just the name there). Dashboard and Graph are the same page with ?view=, so switching
// between them keeps the picked notebooks, categories and days. Logout is on the Account page.
export function BottomNav() {
  const { pathname, search } = useLocation()
  const onDashboard = pathname === '/dashboard'
  const params = new URLSearchParams(onDashboard ? search : '')
  const graph = params.get('view') === 'graph'

  params.delete('view')
  const rest = params.toString()
  const notebookHref = rest ? `/dashboard?${rest}` : '/dashboard'
  params.set('view', 'graph')
  const graphHref = `/dashboard?${params}`

  const items: [string, string, LucideIcon, boolean][] = [
    ['Management', '/management', NotebookPen, pathname === '/management'],
    ['Dashboard', notebookHref, ReceiptText, onDashboard && !graph],
    ['Graph', graphHref, ChartPie, onDashboard && graph],
    ['Account', '/account', CircleUser, pathname === '/account'],
  ]

  return (
    <nav
      aria-label="Main"
      className="sticky bottom-0 z-30 flex shrink-0 select-none bg-ink pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map(([label, to, Icon, active]) => (
        <Link
          key={label}
          to={to}
          aria-label={label}
          title={label}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'flex h-14 flex-1 items-center justify-center transition-colors',
            active ? 'text-lime' : 'text-white/70 hover:text-white',
          )}
        >
          <Icon aria-hidden className="size-6" strokeWidth={active ? 2.25 : 1.75} />
        </Link>
      ))}
    </nav>
  )
}
