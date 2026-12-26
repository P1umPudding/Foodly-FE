// Marks someone else's category: an icon where there is no room for „von Anna“ (sidebar, start page, chips), or that text.
// Nothing for an own one.
import { Fragment } from 'react'
import { Users } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import { isOwnCategory } from '../../api/views'
import { useCategoryOwner } from './sharedCategory'
import type { UserCategory } from '../../api/protocol'

type Props = { category: UserCategory; className?: string }

export function SharedCategoryIcon({ category, className }: Props) {
  return isOwnCategory(category) ? null : (
    <>
      <Users aria-hidden data-testid="shared-category" className={cn('size-3.5 shrink-0', className)} />
      <span className="sr-only">
        , <OwnerName category={category} />
      </span>
    </>
  )
}

// Behind the name, for the lists where two categories can have the same one.
export function CategoryOwnerText({ category, className }: Props) {
  return isOwnCategory(category) ? null : (
    <span className={cn('shrink-0 text-xs font-normal text-muted-foreground', className)}>
      <OwnerName category={category} />
    </span>
  )
}

// Names as running text, for tooltips and screen readers: two categories can have the same one.
export function CategoryNames({ categories }: { categories: UserCategory[] }) {
  return categories.map((c, i) => (
    <Fragment key={c.id}>
      {i > 0 && ', '}
      {c.name}
      {!isOwnCategory(c) && (
        <>
          {' '}
          <OwnerName category={c} />
        </>
      )}
    </Fragment>
  ))
}

function OwnerName({ category }: { category: UserCategory }) {
  return <>{useCategoryOwner(category)}</>
}
