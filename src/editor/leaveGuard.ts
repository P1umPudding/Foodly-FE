// Holds leaving a new, not yet created draft (#400) or an editor whose photos still upload (#453). The app runs on
// <BrowserRouter>, which has no useBlocker, so the ways out that go through app code ask here first: links (the
// editor's click listener), the header's back arrow (a link too) and the Android back button. The browser's own back
// button is not covered.

export type LeaveGuard = (proceed: () => void) => void

let current: LeaveGuard | null = null

// The returned release only clears this guard: StrictMode's second mount may have set a newer one meanwhile.
export function setLeaveGuard(guard: LeaveGuard): () => void {
  current = guard
  return () => {
    if (current === guard) current = null
  }
}

// true: a guard took over and calls `proceed` itself once the user agrees; false: nothing holds, go on.
export function guardLeave(proceed: () => void): boolean {
  if (current === null) return false
  current(proceed)
  return true
}

export function resetLeaveGuardForTests() {
  current = null
}
