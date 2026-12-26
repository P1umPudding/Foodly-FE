// „Link teilen“ (#513): the web address of a page, shared through the system share sheet or copied to the clipboard.
// Kept free of recipe specifics so other shared links (e.g. public links) can reuse shareLink.
import { toast } from '@postxl/ui-components'
import { isNative } from '../native/platform'
import { shareNative } from '../native/share'
import { absoluteHttpUrl } from '../nativeBuild'

// The web app's address, without a trailing slash. VITE_APP_URL first; on the web the page's own origin (never the
// preview's sub-path); natively null without it, since the shell's capacitor:// or localhost origin is useless to
// anyone else (only a mock build gets that far: the REST build aborts without VITE_APP_URL, src/nativeBuild.ts).
export function appUrl(configured: string | undefined = import.meta.env.VITE_APP_URL): string | null {
  const url = absoluteHttpUrl(configured)
  if (url) return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
  return isNative() ? null : window.location.origin
}

export function recipeLink(id: number): string | null {
  const base = appUrl()
  return base === null ? null : `${base}/recipes/${id}`
}

// Readable without an account (#516).
export function publicLink(token: string): string | null {
  const base = appUrl()
  return base === null ? null : `${base}/r/${token}`
}

export function publicCategoryLink(token: string): string | null {
  const base = appUrl()
  return base === null ? null : `${base}/c/${token}`
}

// Offers a role on what it was made for (#873).
export function inviteLink(token: string): string | null {
  const base = appUrl()
  return base === null ? null : `${base}/invite/${token}`
}

// navigator.share only on touch devices: desktop browsers that have it (Safari, Chrome on Windows) copy instead.
function webShareAvailable(): boolean {
  return typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

export async function shareLink({ url, title }: { url: string; title?: string }): Promise<void> {
  try {
    if (isNative()) return await shareNative({ url, title })
    if (webShareAvailable()) return await navigator.share({ url, title })
  } catch (e) {
    // A dismissed sheet is the user's choice. Anything else (no user activation, no share target): copy instead.
    if (isAbort(e)) return
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Link kopiert')
  } catch {
    // No clipboard (permission, insecure context): show the link so it can be copied by hand.
    toast.error('Link konnte nicht kopiert werden', { description: url, duration: 15_000 })
  }
}
