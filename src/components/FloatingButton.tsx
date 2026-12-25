// The phone's round button bottom right above the tab bar: „Neues Rezept“ in the shell, „Hinzufügen“ on a shopping
// list (#859).
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@postxl/ui-components'
import { TriggerButton } from './TriggerButton'

/**
 * The buttons' place, stacked upwards from the last child (#837 puts a second one above the "+"). In the body: inside
 * the page, `useRubberBand`'s transform on <main> would move a fixed element along.
 * Moving it or resizing the button? The phone bottom padding of the pages that show one must still clear its top edge
 * (#74). It never shows in the editor, so it can assume the tab bar.
 */
export function FloatingButtons({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="fixed right-[calc(1rem+env(safe-area-inset-right))] bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-3">
      {children}
    </div>,
    document.body,
  )
}

export const FloatingButton = forwardRef<
  HTMLButtonElement,
  Omit<ComponentPropsWithoutRef<typeof TriggerButton>, 'size' | 'aria-label'> & { 'aria-label': string }
>(function FloatingButton({ className, ...props }, ref) {
  return (
    <TriggerButton
      ref={ref}
      size="icon"
      className={cn('size-13 rounded-full shadow-[0_6px_20px_rgb(0_0_0/0.22)]', className)}
      {...props}
    />
  )
})
