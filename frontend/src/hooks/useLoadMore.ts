import { useEffect, type RefObject } from 'react'

/**
 * Infinite scroll: fetches the next page when `sentinel` (a row after the last item) comes
 * within 200px of the bottom of the scrolling `root`. Render the sentinel only while
 * hasNextPage is true.
 */
export function useLoadMore(
  sentinel: RefObject<Element | null>,
  root: RefObject<Element | null>,
  {
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  }: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown },
) {
  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isFetchingNextPage) void fetchNextPage()
      },
      { root: root.current, rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [sentinel, root, hasNextPage, isFetchingNextPage, fetchNextPage])
}
