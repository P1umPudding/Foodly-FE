// The phone sheet shared by every bottom sheet (docs/design.md §7), on vaul: it closes by swiping down, by a tap on the
// overlay, Escape and Android's back button. vaul directly, not postxl's Drawer, whose wrapper builds in a thick grip.
// vaul and postxl share one Radix Dialog, so postxl's SheetTrigger, SheetClose and SheetTitle work in here.
import {
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { Drawer } from 'vaul'
import { Sheet, SheetClose, SheetDescription, SheetTitle, cn } from '@postxl/ui-components'
import { focusContainer } from '../hooks/useFocusOnOpen'
import { useVisualViewportInset } from '../hooks/useVisualViewportInset'
import { PANEL_TITLE, PanelCloseButton, PanelHead } from './PanelHead'

// vaul's own transition, for the one move it doesn't make itself (see springBack).
const EASE = '0.5s cubic-bezier(0.32, 0.72, 0, 1)'

// A swipe asks the caller to close. One that refuses (a save is running) keeps the sheet open, but vaul has let go of it
// where the finger left it: put it back.
function springBack(event: ReactPointerEvent<HTMLDivElement>, open: boolean) {
  if (open) return
  const sheet = (event.target as Element).closest<HTMLElement>('[data-vaul-drawer]')
  requestAnimationFrame(() => {
    if (sheet?.dataset.state !== 'open') return
    sheet.style.transition = `transform ${EASE}`
    sheet.style.transform = 'translate3d(0, 0, 0)'
    const overlay = sheet.previousElementSibling
    if (overlay instanceof HTMLElement && overlay.hasAttribute('data-vaul-overlay')) {
      overlay.style.transition = `opacity ${EASE}`
      overlay.style.opacity = '1'
    }
  })
}

type RootProps = {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  // false: the page beside it stays usable, and a tap there doesn't close the sheet.
  modal?: boolean
  // Only the grip drags the sheet, for content with drag gestures of its own.
  handleOnly?: boolean
  children: ReactNode
}

// The root of a bottom sheet: open state, trigger and `modal` stay with the caller, as with postxl's Sheet.
export function BottomSheetRoot({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  modal = true,
  handleOnly,
  children,
}: RootProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const open = openProp ?? ownOpen
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwnOpen(next)
    onOpenChange?.(next)
  }
  return (
    <Drawer.Root
      open={open}
      onOpenChange={setOpen}
      modal={modal}
      handleOnly={handleOnly}
      onRelease={springBack}
      // The keyboard is ours (`--vv-inset`, #220); vaul must neither move the sheet for it nor fix the body.
      repositionInputs={false}
      noBodyStyles
      // Where the focus goes is decided in BottomSheet; without this vaul would leave it on the page behind.
      autoFocus
    >
      {/* vaul opens Radix as a modal dialog even with modal={false}, which hides the page from screen readers and traps
          the focus. A dialog root of our own in between is the one the parts below then use. */}
      {modal ? (
        children
      ) : (
        <Sheet modal={false} open={open} onOpenChange={setOpen}>
          {children}
        </Sheet>
      )}
    </Drawer.Root>
  )
}

export type BottomSheetProps = Omit<ComponentPropsWithoutRef<typeof Drawer.Content>, 'title'> & {
  title: ReactNode
  description: string
  // Off: the caller lays out its own scroll region (e.g. a fixed part above a scrolling one).
  scroll?: boolean
  // Fixed below the scroll region.
  footer?: ReactNode
  // For lists and menus that can be long: opens at half the screen at most and is pulled up to 80 %. Not for forms,
  // whose height the keyboard already changes.
  expandable?: boolean
  // A visible ✕, for the sheet a tap beside it doesn't close (the timers).
  showClose?: boolean
  __e2e_test_id__?: string
}

const HALF = 0.5
const FULL = 0.8
// How far up the finger has to go for the sheet to stay up, and before it counts as a drag at all.
const EXPAND_AFTER = 40
const DRAG_FROM = 10

// Fields that bring up the keyboard; a ticked checkbox must not move the list under the finger.
const isTextField = (el: EventTarget) =>
  el instanceof Element &&
  el.matches(
    'textarea, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=file], [type=color])',
  )

// The way up from half to 80 %; the way down is vaul's, and a gesture that starts downwards stays with it. While the
// finger is down the height follows it as `--sheet-h`, a continuous value like `--vv-inset`.
function useExpand(expandable: boolean) {
  const [expanded, setExpanded] = useState(!expandable)
  const region = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; up: number } | null>(null)

  const overflows = () => {
    const el = region.current
    return el !== null && el.scrollHeight > el.clientHeight
  }
  const end = (e: ReactPointerEvent<HTMLElement>) => {
    const up = drag.current?.up ?? 0
    drag.current = null
    e.currentTarget.style.removeProperty('--sheet-h')
    if (up >= EXPAND_AFTER) setExpanded(true)
  }
  const handlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      // React sends events of popovers opened from the sheet through here, too.
      if (!e.currentTarget.contains(e.target as Node)) return
      if ((e.target as Element).closest('[data-vaul-no-drag]') || !overflows()) return
      drag.current = { y: e.clientY, up: 0 }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (!drag.current) return
      drag.current.up = drag.current.y - e.clientY
      if (drag.current.up < -DRAG_FROM) return end(e)
      if (drag.current.up < DRAG_FROM) return
      const height = Math.min(window.innerHeight * HALF + drag.current.up, window.innerHeight * FULL)
      e.currentTarget.style.setProperty('--sheet-h', `${height}px`)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onWheel: (e: { deltaY: number }) => {
      if (e.deltaY > 0 && overflows()) setExpanded(true)
    },
    // The keyboard is about to take its share of the height.
    onFocus: (e: { target: EventTarget }) => {
      if (isTextField(e.target)) setExpanded(true)
    },
  }
  const reset = () => {
    // Expanding by focus takes the handlers away before the pointer is up.
    drag.current = null
    setExpanded(!expandable)
  }
  return { expanded, region, handlers: expanded ? undefined : handlers, reset }
}

// Grip, then the title; „Schließen“ is there for screen readers and the keyboard only, unless `showClose`.
// Goes inside a <BottomSheetRoot>.
export function BottomSheet({
  title,
  description,
  scroll = true,
  footer,
  expandable = false,
  showClose = false,
  className,
  children,
  __e2e_test_id__,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: BottomSheetProps) {
  const keyboardInsetRef = useVisualViewportInset<HTMLDivElement>()
  const { expanded, region, handlers, reset } = useExpand(expandable)
  // The sheet itself, not its first control: that is the hidden „Schließen“, or a field that opens the keyboard (#639).
  return (
    <Drawer.Portal>
      <Drawer.Overlay className="fixed inset-0 z-50 bg-black/80 motion-reduce:animate-none! motion-reduce:transition-none!" />
      <Drawer.Content
        {...props}
        {...handlers}
        data-test-id={__e2e_test_id__}
        ref={keyboardInsetRef}
        onOpenAutoFocus={onOpenAutoFocus ?? focusContainer}
        onCloseAutoFocus={(e) => {
          // It has slid out by now: the next opening starts at half height again.
          reset()
          onCloseAutoFocus?.(e)
        }}
        // --vv-inset: the part the on-screen keyboard covers (#220). The sheet sits on top of it, so the footer stays
        // visible where neither fixed bottom-0 nor dvh notice the keyboard. Height: 80 % as usual, but never more than
        // the visible area above the keyboard, --vv-height (minus 2 rem, so the head isn't flush with the top). The home
        // indicator lies under the keyboard then, so its padding gives way. The var() fallbacks matter: unset, `bottom`
        // would turn invalid and fall back to auto.
        // The `!` ones beat vaul's own styles, which come without a cascade layer.
        className={cn(
          'fixed inset-x-0 bottom-[var(--vv-inset,0px)] z-50 flex flex-col rounded-t-lg border-t bg-background shadow-lg outline-none pb-[max(0px,env(safe-area-inset-bottom)_-_var(--vv-inset,0px))]',
          'motion-reduce:animate-none! motion-reduce:transition-none!',
          expanded
            ? 'max-h-[min(80dvh,calc(var(--vv-height,100dvh)_-_2rem))]'
            : 'max-h-[min(var(--sheet-h,50dvh),calc(var(--vv-height,100dvh)_-_2rem))]',
          className,
        )}
      >
        <Drawer.Handle className="mt-2! h-1! w-9! shrink-0 rounded-sm! bg-border-strong! opacity-100!" />
        <PanelHead
          title={<SheetTitle className={PANEL_TITLE}>{title}</SheetTitle>}
          close={
            // Button wraps SheetClose, not the other way round: the postxl Button doesn't forwardRef.
            <PanelCloseButton asChild className={showClose ? undefined : 'sr-only focus-visible:not-sr-only'}>
              <SheetClose>
                <X />
              </SheetClose>
            </PanelCloseButton>
          }
        />
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {scroll ? (
          <div
            ref={region}
            className={cn(
              'min-h-0 flex-1 overscroll-contain px-4 pt-1.5 pb-4',
              // Still at half height a drag up pulls the sheet instead of scrolling; touch-none, or the browser takes the
              // gesture over and cancels ours.
              expanded ? 'overflow-y-auto' : 'touch-none overflow-hidden',
            )}
          >
            {children}
          </div>
        ) : (
          children
        )}
        {footer}
      </Drawer.Content>
    </Drawer.Portal>
  )
}
