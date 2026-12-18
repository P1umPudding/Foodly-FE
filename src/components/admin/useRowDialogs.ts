import { useRef, useState } from 'react'

// One dialog at a time for a list's rows (pattern: pages/Groups.tsx). `target` outlives `open`, so a closing dialog
// keeps its row during the exit animation; `key` is new per opening, so the dialog starts from scratch. Closing puts
// the focus back on the row's ⋯, or on `fallback` when the row is gone.
export function useRowDialogs<Kind extends string, Target, Id>(idOf: (target: Target) => Id) {
  const [dialog, setDialog] = useState<{ kind: Kind; target: Target; open: boolean; key: number } | null>(null)
  const openings = useRef(0)
  const triggers = useRef(new Map<Id, HTMLButtonElement>())
  const fallback = useRef<HTMLButtonElement | null>(null)

  return {
    dialog,
    fallback,
    open: (kind: Kind, target: Target) => setDialog({ kind, target, open: true, key: ++openings.current }),
    // Hands the same row to the next dialog (e.g. from „Passwort zurücksetzen?“ to the new password).
    // A new `target` replaces the row's data (the same row, e.g. „Stattdessen zu X zuordnen“, #708).
    switchTo: (kind: Kind, target?: Target) =>
      setDialog((d) => (d ? { ...d, kind, target: target ?? d.target, open: true, key: ++openings.current } : d)),
    close: () => setDialog((d) => (d ? { ...d, open: false } : d)),
    triggerRef: (id: Id) => (el: HTMLButtonElement | null) => {
      if (el) triggers.current.set(id, el)
      else triggers.current.delete(id)
    },
    // Focus a row's ⋯ (or `fallback`) after an action moved or removed the row the focus was on.
    focus: (id: Id) => (triggers.current.get(id) ?? fallback.current)?.focus(),
    restoreFocus: (e: Event) => {
      e.preventDefault()
      const trigger = dialog ? triggers.current.get(idOf(dialog.target)) : undefined
      ;(trigger ?? fallback.current)?.focus()
    },
  }
}
