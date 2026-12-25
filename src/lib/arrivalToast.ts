// A toast for a page that is about to open inside the signed-in app. Pages outside it (`/invite/:token`) have no Toaster,
// and sonner drops what was sent before its Toaster mounted; so the text waits here until AppToaster takes it. Kept in
// memory, not in the history entry, where a reload would show it again.
let waiting: string | null = null

export function toastOnArrival(text: string): void {
  waiting = text
}

export function takeArrivalToast(): string | null {
  const text = waiting
  waiting = null
  return text
}
