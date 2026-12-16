// A step or note row while its text is in use on a phone (#638): the side columns (number, ⋮) fold away so the
// field takes the row's full width; out of the tab order meanwhile (inert), back with the blur. Desktop keeps them.
import { useState } from 'react'
import { cn } from '@postxl/ui-components'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { reducedMotion } from '../../lib/reducedMotion'

export function useFieldRow() {
  const isDesktop = useIsDesktop()
  const [active, setActive] = useState(false)
  const wide = active && !isDesktop
  const animate = !reducedMotion()
  return {
    wide,
    onActiveChange: setActive,
    rowMotion: animate ? 'transition-[grid-template-columns,column-gap] duration-200 ease-out' : undefined,
    // Spread on the wrapper of a side column. React 18 has no `inert` prop; the attribute passes through as a string.
    side: {
      // Clipped only while folded: at rest the ⋮'s focus ring reaches past the column.
      className: cn('min-w-0', animate && 'transition-opacity duration-200', wide && 'overflow-hidden opacity-0'),
      ...(wide ? ({ inert: '' } as object) : {}),
    },
  }
}
