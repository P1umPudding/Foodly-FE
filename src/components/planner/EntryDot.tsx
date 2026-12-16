// The month grid's short form of a plan entry: a dot in the recipe's category colour (neutral --cat-dot without a
// category; a free text or a recipe out of reach neutral muted, issue #666) and the name.
import { cn } from '@postxl/ui-components'
import type { MealPlanEntry, UserCategory } from '../../api/protocol'
import { categoryColorVars } from '../../lib/categoryColor'
import { TagText } from '../TagText'

// The colour comes from the user's own categories; the server sends none (spec „Daten je Ansicht“).
export function firstCategory(categories: UserCategory[], recipeId: number): UserCategory | undefined {
  return categories.find((c) => c.recipes.includes(recipeId))
}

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
