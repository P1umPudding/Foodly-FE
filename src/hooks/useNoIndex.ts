import { useEffect } from 'react'

// Pages behind a link someone passed on (`/r/:token`, `/c/:token`, `/invite/:token`) stay out of search engines while
// they are open.
export function useNoIndex(): void {
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.append(meta)
    return () => meta.remove()
  }, [])
}
