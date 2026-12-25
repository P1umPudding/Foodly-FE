// Signing out leaves no per-user data in localStorage (#502): list state, timers, stub data and whatever comes next
// under a `foodly` key. Device settings stay, and so do the keys their own code clears (session, offline owner).
// An expired session keeps everything, so the same user can go on offline; another user's sign-in already resets
// what is per-user (keyed by user id, or claimed anew like the offline store). Called by foodly.auth.signOut only.
const KEEP = new Set([
  'foodly-theme',
  'foodly:sidebar-collapsed',
  'foodly.offline.settings',
  'foodly.auth',
  'foodly.offline.owner',
  'foodly.cook.view',
  'foodly.cook.textSize',
])

export function clearUserStorage(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const key of keys) if (key !== null && /^foodly[.:-]/.test(key) && !KEEP.has(key)) localStorage.removeItem(key)
  } catch {
    // Blocked storage: nothing stored then either.
  }
}
