import { useSyncExternalStore } from 'react'

// Tailwind's `md` breakpoint. Pages pick the grid (desktop) or the cards (phones) with it, so
// only one of them is mounted and fetching.
const QUERY = '(min-width: 768px)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches)
}
