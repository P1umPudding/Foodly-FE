// The postxl Switch (36 × 20) with a tap target ≥ 40 × 40 on touch (design.md §7), without growing the switch:
// ::after sits on the padding box, which border-2 shrinks to 32 × 16, so the insets make it 40 × 40. It reaches 10 px
// above and below the switch and 2 px to each side; callers keep that room free of other controls.
import type { ComponentPropsWithoutRef } from 'react'
import { Switch, cn } from '@postxl/ui-components'

const SWITCH_TOUCH = 'relative touch:after:absolute touch:after:-inset-x-1 touch:after:-inset-y-3'

export function TouchSwitch({ className, ...props }: ComponentPropsWithoutRef<typeof Switch>) {
  return <Switch className={cn(SWITCH_TOUCH, className)} {...props} />
}
