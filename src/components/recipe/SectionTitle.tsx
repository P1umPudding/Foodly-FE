import type { ComponentProps } from 'react'
import { cn } from '@postxl/ui-components'

// The detail page's section titles. 19 px has no token in the text scale; the margin stays with each caller.
export function SectionTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={cn('font-display text-[19px] leading-tight text-foreground', className)} {...props} />
}
