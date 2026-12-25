import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { PANEL_TITLE, PanelCloseButton, PanelHead } from '../components/PanelHead'
import { ResponsivePanel } from '../components/ResponsivePanel'
import { useTimers } from './TimerProvider'
import { useTimerPanel } from './TimerPanelContext'
import { TimerToggle } from './TimerToggle'
import { TimerRow } from './TimerRow'
import { TimerForm } from './TimerForm'
import { NotificationHint } from './NotificationHint'

// Shell-header widget: the trigger plus a popover (desktop) or bottom sheet (phone). The open
// state comes from TimerPanelProvider so a time chip in the page can open the panel too; the
// local state only covers a panel rendered without the shell.
export function TimerPanel() {
  const shared = useTimerPanel()
  const [localOpen, setLocalOpen] = useState(false)
  const open = shared?.open ?? localOpen
  const setOpen = (next: boolean) => (shared ? shared.setOpen(next) : setLocalOpen(next))
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { timers } = useTimers()

  // Radix would always return focus to the header button, but a time chip in the page may have opened the
  // panel. Send it back to that chip, else to the header button — unless the panel closed because the user
  // clicked elsewhere: that click owns the focus now.
  const closedByOutsideClick = useRef(false)
  const onInteractOutside = (e: Event) => {
    const target = outsideTarget(e)
    keepOpenForToast(e)
    // A time chip in the page opens the panel itself; closing first would make the panel flicker.
    if (isTimerChip(target)) e.preventDefault()
    // A press on the header button is not "outside": the button toggles the panel itself. Radix checks this
    // too, but only after calling us, so without this line the flag below would be set and focus lost.
    if (triggerRef.current?.contains(target)) e.preventDefault()
    if (!e.defaultPrevented) closedByOutsideClick.current = true
  }
  // Escape in a duration wheel's text field only drops that edit (WheelPicker), the panel stays open.
  const keepOpenWhileTyping = (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.closest?.('[data-wheel-edit]')) e.preventDefault()
  }
  // Reopened during the closing animation, Radix never fires onCloseAutoFocus, so the flag would linger.
  useEffect(() => {
    if (open) closedByOutsideClick.current = false
  }, [open])
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    const returnTo = shared?.takeReturnFocus()
    if (closedByOutsideClick.current) {
      closedByOutsideClick.current = false
      return
    }
    ;(returnTo ?? triggerRef.current)?.focus()
  }

  // Named timers first (the ephemeral unnamed ones sink below); within each
  // group, expired/alarming first, then by remaining time ascending.
  const ordered = [...timers].sort((a, b) => {
    const aNamed = a.label.trim() !== ''
    const bNamed = b.label.trim() !== ''
    if (aNamed !== bNamed) return aNamed ? -1 : 1
    if ((a.status === 'expired') !== (b.status === 'expired')) return a.status === 'expired' ? -1 : 1
    return a.remainingMs - b.remainingMs
  })

  // Running timers first, then the form (mockup order); the whole body scrolls, so a long list pushes the form
  // down rather than squeezing it.
  const body = (
    <>
      <NotificationHint />
      {ordered.length === 0 ? (
        <p className="text-muted-foreground">Kein Timer läuft.</p>
      ) : (
        <div>
          {ordered.map((t) => (
            <TimerRow key={t.id} timer={t} />
          ))}
        </div>
      )}
      <div className="mt-[18px]">
        <TimerForm />
      </div>
      <p className="mt-2.5 text-xs text-muted-foreground">
        Timer laufen weiter, wenn du die Seite wechselst. Zeitangaben in Rezeptschritten starten direkt einen Timer.
      </p>
    </>
  )

  // Non-modal on both layouts so a timer-expired toast stays clickable while the panel is open
  // (a modal dialog makes everything outside it inert).
  return (
    <ResponsivePanel
      open={open}
      onOpenChange={setOpen}
      modal={false}
      trigger={<TimerToggle ref={triggerRef} />}
      onInteractOutside={onInteractOutside}
      onEscapeKeyDown={keepOpenWhileTyping}
      onCloseAutoFocus={restoreFocus}
      popover={{
        'aria-label': 'Timer',
        align: 'end',
        className: 'flex max-h-[min(36rem,80vh)] w-90 flex-col p-0',
      }}
      sheet={{
        title: 'Timer',
        description: 'Küchen-Timer verwalten',
        // A tap beside it doesn't close it, and the duration wheels are dragged themselves.
        showClose: true,
        handleOnly: true,
        __e2e_test_id__: 'timer-sheet',
      }}
    >
      {(variant) =>
        variant === 'popover' ? (
          <>
            {/* The phone sheet brings this head itself (BottomSheet). */}
            <PanelHead
              title={<h2 className={PANEL_TITLE}>Timer</h2>}
              close={
                <PanelCloseButton onClick={() => setOpen(false)}>
                  <X />
                </PanelCloseButton>
              }
            />
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-1.5 pb-4">{body}</div>
          </>
        ) : (
          body
        )
      }
    </ResponsivePanel>
  )
}

// Clicking a toast's Stopp action lands "outside" the panel; without this it
// would be treated as a click-away and close the panel. Keep it open so the
// action fires against a still-mounted timer row.
function keepOpenForToast(e: Event): void {
  const target = outsideTarget(e)
  if (target instanceof Element && target.closest('[data-sonner-toaster]')) e.preventDefault()
}

function isTimerChip(target: Node | null): boolean {
  return target instanceof Element && target.closest('[data-timer-chip]') !== null
}

function outsideTarget(e: Event): Node | null {
  const target = (e as CustomEvent<{ originalEvent?: Event }>).detail?.originalEvent?.target
  return target instanceof Node ? target : null
}
