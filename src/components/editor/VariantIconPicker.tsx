// „„X“ mit Symbol …“ (#772): the symbol picker opened from a tag suggestion. The option is no trigger (it lives in a
// listbox the input drives), so an empty anchor where the caller places it stands in for one. `name` set: open.
import { forwardRef } from 'react'
import { IconPicker } from '../tags/IconPicker'

const Anchor = forwardRef<HTMLSpanElement, { className?: string }>(function Anchor({ className, ...props }, ref) {
  return <span ref={ref} aria-hidden tabIndex={-1} className={className} {...props} />
})

export function VariantIconPicker({
  name,
  onPick,
  onClose,
  onCloseAutoFocus,
  anchorClassName = 'absolute top-full left-0',
}: {
  name: string | null
  onPick: (name: string, ref: string) => void
  // Picked or not: the picker is closed.
  onClose: () => void
  onCloseAutoFocus?: (e: Event) => void
  anchorClassName?: string
}) {
  return (
    <IconPicker
      trigger={<Anchor className={anchorClassName} />}
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      // „Kein Symbol“ only shows with a current symbol, which a new variant doesn't have.
      onPick={(ref) => {
        if (name !== null && ref) onPick(name, ref)
      }}
    />
  )
}
