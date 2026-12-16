// The app's Tooltip: postxl's, except that on touch (design.md §7) an uncontrolled tooltip never opens. Radix opens
// it on focus, so a tap on an icon button flashed it until the navigation or the blur closed it (#519). A controlled
// tooltip (`open` set) is left alone: its owner opens it on purpose. Lint forbids the postxl names elsewhere.
import { useState, type ComponentProps } from 'react'
import { Tooltip as PostxlTooltip } from '@postxl/ui-components'
import { useCoarsePointer } from '../hooks/useCoarsePointer'

export { TooltipContent, TooltipTrigger } from '@postxl/ui-components'

export function Tooltip({ open, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof PostxlTooltip>) {
  const touch = useCoarsePointer()
  // Always controlled from here, so a live switch of the media query never flips Radix between controlled and
  // uncontrolled.
  const [ownOpen, setOwnOpen] = useState(defaultOpen ?? false)
  // Turning into touch while open: Radix sees `open` false already and sends no close, so forget the open here, or it
  // would come back with the mouse.
  const [wasTouch, setWasTouch] = useState(touch)
  if (touch !== wasTouch) {
    setWasTouch(touch)
    if (touch) setOwnOpen(false)
  }
  if (open !== undefined) return <PostxlTooltip open={open} onOpenChange={onOpenChange} {...props} />
  return (
    <PostxlTooltip
      open={!touch && ownOpen}
      onOpenChange={(next) => {
        if (touch && next) return
        setOwnOpen(next)
        onOpenChange?.(next)
      }}
      {...props}
    />
  )
}
