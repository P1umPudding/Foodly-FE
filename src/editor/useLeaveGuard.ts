// "Entwurf verwerfen?" for a new draft (#400). Without a data router nothing can hold a navigation, so this catches the
// ways out that pass through app code: a click on an in-app link (a capture listener on the document runs before React
// Router's Link and the header's back arrow, which both skip a prevented click) and the Android back button
// (leaveGuard). On "Verwerfen" the held way out is replayed: the same link clicked again, so it does exactly what it
// would have done. While photos upload (#453) the same ways out are held with `onBlocked` (a toast) instead of the
// dialog, and nothing is replayed: the user leaves again once the upload is done.
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, type To } from 'react-router'
import { setLeaveGuard } from './leaveGuard'

// main.tsx hands BASE_URL to the router as its basename (e.g. the Skaile preview's sub-path).
const BASENAME = import.meta.env.BASE_URL

// A link's address as a router path, without the base path.
export function routerPath(url: URL, basename: string): To {
  const base = basename.replace(/\/+$/, '')
  const inside = base !== '' && url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length) : url.pathname
  return { pathname: inside.startsWith('/') ? inside : `/${inside}`, search: url.search, hash: url.hash }
}

export function useLeaveGuard(active: boolean, onBlocked?: () => void) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  // This page as the address bar has it, to tell a jump within it from a way out. Encoded like `URL.pathname`.
  const here = encodeURI(`${BASENAME.replace(/\/+$/, '')}${pathname}`) + search
  const hereRef = useRef(here)
  useEffect(() => {
    hereRef.current = here
  })
  // Read when a way out is held, so switching between the dialog and the toast doesn't re-register the guard.
  const blockedRef = useRef(onBlocked)
  useEffect(() => {
    blockedRef.current = onBlocked
  })
  const [held, setHeld] = useState<(() => void) | null>(null)
  const release = useRef<(() => void) | null>(null)
  // Set only while a held way out is replayed, so its own click passes.
  const replaying = useRef(false)

  useEffect(() => {
    if (!active) return
    const hold = (proceed: () => void) => {
      if (blockedRef.current) {
        // A way out held by the dialog earlier mustn't pop up again once the upload is done.
        setHeld(null)
        blockedRef.current()
      } else setHeld(() => proceed)
    }
    release.current = setLeaveGuard(hold)
    const onClick = (e: MouseEvent) => {
      if (replaying.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const anchor = e.target instanceof Element ? e.target.closest('a[href]') : null
      // A new tab or a download leaves the draft where it is.
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target !== '' || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href)
      if (url.origin !== window.location.origin) return
      // Only a jump to an anchor stays on the page. A link to this very page is a way out too: it makes a new history
      // entry, and a new recipe's editor remounts per entry (the sidebar's „Neues Rezept“ on /recipes/new).
      if (url.pathname + url.search === hereRef.current && url.hash !== '') return
      e.preventDefault()
      const to = routerPath(url, BASENAME)
      // A link gone meanwhile (a closed menu) can't be clicked again: then its address, without the link's state and
      // replace.
      hold(() => {
        if (anchor.isConnected) anchor.click()
        else void navigate(to)
      })
    }
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      release.current?.()
      release.current = null
    }
  }, [active, navigate])

  const discard = () => {
    const proceed = held
    setHeld(null)
    release.current?.()
    release.current = null
    replaying.current = true
    try {
      proceed?.()
    } finally {
      replaying.current = false
    }
  }

  return { asking: active && onBlocked === undefined && held !== null, stay: () => setHeld(null), discard }
}
