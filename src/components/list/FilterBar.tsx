import { Clock, Folder, ListChecks, Tag as TagIcon, Users } from 'lucide-react'
import { Skeleton } from '../Skeleton'
import type { ListState } from '../../list/state'
import { ambiguousCategory, filterLabels } from '../../list/filterLabels'
import { UNCATEGORIZED_ID } from '../../list/filter'
import type { Ingredient, Tag, UserCategory } from '../../api/protocol'
import { useUser, type CatalogStatus, type CategoriesStatus } from '../../catalog/CatalogProvider'
import { CatalogLoadError } from '../CatalogLoadError'
import { FilterButton } from './FilterButton'
import { CategoryFilter } from './filters/CategoryFilter'
import { TagFilter } from './filters/TagFilter'
import { IngredientFilter } from './filters/IngredientFilter'
import { DurationFilter } from './filters/DurationFilter'
import { AccessFilter } from './filters/AccessFilter'
import { NoMatches } from './filters/FilterCheckRow'

// The filter row under the search: one button per filter, its content in a popover (desktop) or sheet (phone).
// Wraps on the desktop, where a hidden scrollbar would leave buttons out of a mouse's reach next to the expanded
// sidebar; on phones it scrolls sideways instead, edge to edge. py-1 there: overflow-x forces overflow-y too,
// which would clip the buttons' 3-px focus ring.
export function FilterBar({
  state,
  set,
  categories,
  categoriesStatus = 'ready',
  tags,
  tagsStatus = 'ready',
  onRetryTags,
  ingredients,
  ingredientsStatus = 'ready',
  onRetryIngredients,
  labelIngredients,
  modal,
}: {
  state: ListState
  set: (patch: Partial<ListState>) => void
  categories: UserCategory[]
  categoriesStatus?: CategoriesStatus
  tags: Tag[]
  tagsStatus?: CatalogStatus
  onRetryTags?: () => void
  // Options to pick from (may be only those on the loaded recipes).
  ingredients: Ingredient[]
  // Full catalog, so a selected ingredient that no loaded recipe uses still reads by name.
  labelIngredients: Ingredient[]
  ingredientsStatus?: CatalogStatus
  onRetryIngredients?: () => void
  // Inside a modal dialog: its scroll lock would swallow the wheel over a non-modal popover, which lives outside it.
  modal?: boolean
}) {
  // Only a successful load says an id is gone; offline, after an error or with nothing loaded the ids keep their labels.
  const tagsKnown =
    tagsStatus === 'ready' && tags.length > 0 && !(typeof navigator !== 'undefined' && !navigator.onLine)
  const labels = filterLabels(state, { categories, ingredients: labelIngredients, tags: tagsKnown ? tags : undefined })
  const ambiguous = ambiguousCategory(state, categories)
  // While the categories load, a filter from the URL would flash "#3" (the other catalogs load before the page
  // renders). "Ohne Kategorie" needs no catalog. After a load error the list passes no category selection: it is
  // ignored until a retry succeeds.
  const unresolved = categoriesStatus === 'loading' && state.categories.some((id) => id !== UNCATEGORIZED_ID)
  const categoryValue = unresolved && labels.category ? { first: '…', more: 0 } : labels.category
  return (
    <div
      role="group"
      aria-label="Filter"
      // In a sheet („Rezepte hinzufügen“) the row scrolls sideways instead of dragging the sheet.
      data-vaul-no-drag
      className="flex flex-wrap gap-1.5 phone:-mx-4 phone:-my-1 phone:flex-nowrap phone:overflow-x-auto phone:px-4 phone:py-1 phone:*:shrink-0 phone:[scrollbar-width:none] phone:[&::-webkit-scrollbar]:hidden"
    >
      <FilterButton
        modal={modal}
        label="Kategorie"
        icon={Folder}
        value={categoryValue}
        addition={ambiguous && !unresolved && <OwnerInBrackets category={ambiguous} />}
        onClear={() => set({ categories: [] })}
      >
        {categoriesStatus === 'loading' ? (
          <OptionsSkeleton testId="category-skeleton" />
        ) : categoriesStatus === 'error' ? (
          // The list shows the error with its retry; offering a selection here would write a filter that is ignored.
          <NoMatches>Kategorien nicht verfügbar</NoMatches>
        ) : (
          <CategoryFilter categories={categories} selected={state.categories} set={set} />
        )}
      </FilterButton>
      <FilterButton modal={modal} label="Tags" icon={TagIcon} value={labels.tags} onClear={() => set({ tags: [] })}>
        {tagsStatus === 'loading' ? (
          <OptionsSkeleton testId="tag-skeleton" />
        ) : tagsStatus === 'error' ? (
          <CatalogLoadError text="Tags konnten nicht geladen werden." onRetry={onRetryTags} />
        ) : tags.length === 0 ? (
          <NoMatches>Keine Tags</NoMatches>
        ) : (
          <TagFilter tags={tags} selected={state.tags} set={set} />
        )}
      </FilterButton>
      <FilterButton
        modal={modal}
        label="Zutaten"
        icon={ListChecks}
        value={labels.ingredients}
        onClear={() => set({ ingredients: [] })}
      >
        {ingredientsStatus === 'loading' ? (
          <OptionsSkeleton testId="ingredient-skeleton" />
        ) : ingredientsStatus === 'error' ? (
          <CatalogLoadError text="Zutaten konnten nicht geladen werden." onRetry={onRetryIngredients} />
        ) : ingredients.length === 0 ? (
          <NoMatches>Keine Zutaten</NoMatches>
        ) : (
          <IngredientFilter ingredients={ingredients} selected={state.ingredients} set={set} />
        )}
      </FilterButton>
      <FilterButton
        modal={modal}
        label="Arbeitszeit"
        icon={Clock}
        value={labels.duration}
        onClear={() => set({ durationMax: null })}
      >
        <DurationFilter value={state.durationMax} set={set} />
      </FilterButton>
      <FilterButton
        modal={modal}
        label="Zugriff"
        icon={Users}
        value={labels.access}
        onClear={() => set({ role: 'any', collab: 'any' })}
      >
        <AccessFilter role={state.role} collab={state.collab} set={set} />
      </FilterButton>
    </div>
  )
}

function OptionsSkeleton({ testId }: { testId: string }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-8 w-full rounded-md" />
      ))}
    </div>
  )
}

function OwnerInBrackets({ category }: { category: UserCategory }) {
  const owner = useUser(category.user)
  return <> ({owner?.name ?? 'mit dir geteilt'})</>
}
