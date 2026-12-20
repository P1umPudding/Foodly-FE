// „„X“ mit Symbol …“ (#772): the symbol picker opened from a tag suggestion. The option is no trigger (it lives in a
// listbox the input drives), so an empty anchor where the caller places it stands in for one. `name` set: open.
import { forwardRef, useRef } from 'react'
import { IconPicker } from '../tags/IconPicker'

const Anchor = forwardRef<HTMLSpanElement, { className?: string }>(function Anchor({ className, ...props }, ref) {
  return <span ref={ref} aria-hidden tabIndex={-1} className={className} {...props} />
})

export function VariantIconPicker({
  name,
  onPick,
  onClose,
  onRefocus,
  anchorClassName = 'absolute top-full left-0',
}: {
  name: string | null
  onPick: (name: string, ref: string) => void
  // Picked or not: the picker is closed.
  onClose: () => void
  // After a pick or Escape: the caller puts the focus back (true: done). Never after a click elsewhere on the desktop
  // (a non-modal popover): the focus stays where that click put it.
  onRefocus: (picked: boolean) => boolean
  anchorClassName?: string
}) {
  const picked = useRef(false)
  const outside = useRef(false)
  return (
    <IconPicker
      trigger={<Anchor className={anchorClassName} />}
      open={name !== null}
      onOpenChange={(open) => {
        if (open) return
        onClose()
      }}
      onInteractOutside={() => {
        outside.current = true
      }}
      onCloseAutoFocus={(e) => {
        // Never back to the anchor: it is no place for the focus.
        e.preventDefault()
        if (!outside.current) onRefocus(picked.current)
        picked.current = false
        outside.current = false
      }}
      // „Kein Symbol“ only shows with a current symbol, which a new variant doesn't have.
      onPick={(ref) => {
        if (name === null || !ref) return
        picked.current = true
        onPick(name, ref)
      }}
    />
  )
}
