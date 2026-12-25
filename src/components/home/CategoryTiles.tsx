// Start page section "Kategorien" (D2): the user's categories as borderless tinted tiles linking to their pages,
// an auto-fill grid on wider screens. On phones a 2-column grid of at most 6 tiles, the 6th „+N weitere“ unfolding the
// rest (Kolja, 16.12., #631; before: one horizontally scrolling strip, where one didn't notice it went on).
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@postxl/ui-components'
import { Skeleton } from '../Skeleton'
import { useCategories } from '../../catalog/CatalogProvider'
import { categoryColorVars } from '../../lib/categoryColor'
import { CategoryMark } from '../category/CategoryMark'
import { SharedCategoryIcon } from '../category/SharedCategoryIcon'
import { categoryPageHref } from '../shell/nav'
import { HomeSection } from './HomeSection'
import type { SectionState } from './HomeSections'
import { userErrorText } from '../../lib/errorMessage'
import { useIsDesktop } from '../../hooks/useIsDesktop'

// relative: the tiles' sr-only counts are absolute and must not widen the page (#299).
const LAYOUT = 'relative grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2 phone:grid-cols-2'

// Phone: up to this many tiles; with more, one fewer and „+N weitere“ in the last place.
export const PHONE_MAX_TILES = 6

const recipeCount = (n: number) => `${n} ${n === 1 ? 'Rezept' : 'Rezepte'}`

export function CategoryTiles() {
  const categories = useCategories()
  const isDesktop = useIsDesktop()
  // In memory only: every visit to the start page starts folded.
  const [unfolded, setUnfolded] = useState(false)
  // On the <li>: postxl's Button takes no ref (React 18, no forwardRef).
  const moreRef = useRef<HTMLLIElement>(null)
  const firstUnfoldedRef = useRef<HTMLAnchorElement>(null)
  const ordered = [...categories.list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
  const state: SectionState =
    categories.status === 'ready' ? (ordered.length > 0 ? 'ready' : 'empty') : categories.status

  const foldable = !isDesktop && ordered.length > PHONE_MAX_TILES
  const shownCount = foldable && !unfolded ? PHONE_MAX_TILES - 1 : ordered.length
  const hidden = ordered.length - (PHONE_MAX_TILES - 1)

  // The focus moves once the tiles it goes to are rendered: to the first unfolded one, or back to „+N weitere“.
  const focusAfterToggle = useRef(false)
  useEffect(() => {
    if (!focusAfterToggle.current) return
    focusAfterToggle.current = false
    if (unfolded) firstUnfoldedRef.current?.focus()
    else moreRef.current?.querySelector('button')?.focus()
  }, [unfolded])
  const toggle = (next: boolean) => {
    focusAfterToggle.current = true
    setUnfolded(next)
  }

  return (
    <HomeSection
      title="Kategorien"
      link={{ label: 'Verwalten', to: '/categories' }}
      state={state}
      onRetry={categories.retry}
      errorMessage={userErrorText(categories.error)}
      skeleton={
        <div className={LAYOUT}>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} data-testid="category-tile-skeleton" className="h-13 rounded-lg phone:h-11" />
          ))}
        </div>
      }
    >
      <ul className={LAYOUT}>
        {ordered.slice(0, shownCount).map((c, i) => (
          <li key={c.id} className="min-w-0">
            <Link
              ref={foldable && i === PHONE_MAX_TILES - 1 ? firstUnfoldedRef : undefined}
              to={categoryPageHref(c.id)}
              {...categoryColorVars(c)}
              className="flex h-13 min-w-0 items-center gap-2.5 rounded-lg bg-cat-soft pr-3.5 pl-2.5 font-semibold text-cat-ink transition-[filter] outline-none hover:brightness-98 focus-visible:ring-[3px] focus-visible:ring-ring/50 phone:h-11 phone:pr-3"
            >
              {/* On the tinted tile the mark's own soft fill would vanish: it sits on the card surface, in dark mode on a
                  darkened tint instead (the mark sets its own --cat-soft). */}
              <CategoryMark
                category={c}
                size="md"
                className="size-8 rounded-md bg-card text-base/none font-bold phone:size-7 dark:bg-[color-mix(in_oklch,var(--cat-soft)_60%,black)]"
              />
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="truncate">{c.name}</span>
                <SharedCategoryIcon category={c} />
              </span>
              {/* Faded as in the mockup only in dark mode: in light it would drop below AA for small text (design.md). */}
              <span aria-hidden className="shrink-0 text-sm font-medium tabular-nums dark:opacity-70">
                {c.recipes.length}
              </span>
              <span className="sr-only">, {recipeCount(c.recipes.length)}</span>
            </Link>
          </li>
        ))}
        {foldable && !unfolded && (
          <li ref={moreRef} className="min-w-0">
            {/* A button, not a link (Kolja, 16.12.): neutral, no category colour, the tiles' height and shape. */}
            <Button
              variant="ghost"
              aria-expanded={false}
              aria-label={`${hidden} weitere Kategorien anzeigen`}
              className="h-11 w-full justify-start rounded-lg bg-muted px-3 font-semibold text-muted-foreground"
              onClick={() => toggle(true)}
            >
              +{hidden} weitere
            </Button>
          </li>
        )}
      </ul>
      {foldable && unfolded && (
        <div className="mt-1 flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            className="touch:h-10"
            aria-expanded
            aria-label="Weniger Kategorien anzeigen"
            onClick={() => toggle(false)}
          >
            Weniger anzeigen
          </Button>
        </div>
      )}
    </HomeSection>
  )
}
