// The short forms of a plan entry: the dot of the week and day lists in the recipe's category colour (neutral --cat-dot
// without a category; a free text or a recipe out of reach neutral muted, #666) and the month grid's name.
import { cn } from '@postxl/ui-components'
import type { MealPlanEntry, Tag, UserCategory } from '../../api/protocol'
import { categoryColorVars, firstCategory } from '../../lib/categoryColor'
import { plainTagText } from '../../lib/tagTokens'
import { TagText } from '../TagText'

export function EntryDot({
  entry,
  categories,
  className,
}: {
  entry: MealPlanEntry
  categories: UserCategory[]
  className?: string
}) {
  const recipe = entry.recipe
  const category = recipe?.name != null ? firstCategory(categories, recipe.id) : undefined
  return (
    <span
      aria-hidden
      data-testid="planner-dot"
      {...(category ? categoryColorVars(category) : {})}
      className={cn(
        'size-1.5 shrink-0 rounded-full',
        recipe?.name != null ? 'bg-cat-dot' : 'bg-muted-foreground',
        className,
      )}
    />
  )
}

// The entry as plain text, for the month cell's accessible name.
export function entryText(entry: MealPlanEntry, tags: Record<string, Tag>): string {
  if (entry.recipe === null) return entry.text ?? ''
  return entry.recipe.name === null ? 'Kein Zugriff' : plainTagText(entry.recipe.name, tags)
}

export function EntryName({ entry }: { entry: MealPlanEntry }) {
  const { recipe } = entry
  if (recipe === null) return <span className="min-w-0 truncate">{entry.text}</span>
  if (recipe.name === null) return <span className="min-w-0 truncate text-muted-foreground">Kein Zugriff</span>
  return (
    <span className="min-w-0 truncate">
      <TagText value={recipe.name} />
    </span>
  )
}
