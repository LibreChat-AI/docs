'use client'

import { useEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

/** The element a fragment names. */
function findTarget(hash: string): HTMLElement | null {
  if (hash.length < 2) return null
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // A malformed escape names no element; look the raw text up instead.
  }
  return document.getElementById(id)
}

/**
 * A native `<details>` that opens for links into it. Browsers do that only on a full page load,
 * and not all of them, while links on the site navigate without one.
 */
export function Fold({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const fold = ref.current
    if (!fold) return

    const reveal = () => {
      const target = findTarget(window.location.hash)
      if (!target || !fold.contains(target)) return
      fold.open = true
      target.scrollIntoView()
    }

    /**
     * Runs before the router scrolls, so its target is already visible. The router does not scroll
     * for a link to the fragment that is already in the address, so a second click does it here.
     */
    const openForLink = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return
      }
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (link?.origin !== window.location.origin) return
      if (link.pathname !== window.location.pathname) return
      const target = findTarget(link.hash)
      if (!target) return
      if (fold.contains(target)) fold.open = true
      if (link.hash === window.location.hash) target.scrollIntoView()
    }

    reveal()
    window.addEventListener('hashchange', reveal)
    document.addEventListener('click', openForLink, true)
    return () => {
      window.removeEventListener('hashchange', reveal)
      document.removeEventListener('click', openForLink, true)
    }
  }, [])

  return (
    <details
      ref={ref}
      id={id}
      className="group/fold my-0 scroll-m-28 border-t border-border last-of-type:border-b"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm py-3 font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open/fold:rotate-90 motion-reduce:transition-none rtl:-scale-x-100"
          aria-hidden="true"
        />
        {title}
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}
