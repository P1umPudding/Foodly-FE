// One planned entry: a recipe (category dot + linked name), a free text, or a recipe the user can no longer see
// („Kein Zugriff“, spec B-P). `cell` is the desktop grid's compact line, `row` the phone list's with a meta line.
import { Link } from 'react-router'
import { cn } from '@postxl/ui-components'
import type { MealPlanEntry, UserCategory } from '../../api/protocol'
import { useCategories } from '../../catalog/CatalogProvider'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { categoryColorVars } from '../../lib/categoryColor'
import { TagText } from '../TagText'
import { GroupMark } from './GroupMark'

// The colour comes from the user's own categories; the server sends none (spec „Daten je Ansicht“).
function firstCategory(categories: UserCategory[], recipeId: number): UserCategory | undefined {
  return categories.find((c) => c.recipes.includes(recipeId))
}

export function PlannerEntry({
  entry,
  groupName,
  variant,
}: {
  entry: MealPlanEntry
  groupName: string | undefined
  variant: 'cell' | 'row'
}) {
  const categories = useCategories().list
  // A tooltip never opens on touch, so a touch tablet's grid names the group as text too (design.md §7).
  const coarse = useCoarsePointer()
  const groupAsText = variant === 'row' || coarse
  const { recipe } = entry
  const group = entry.groupId === null ? null : <GroupMark name={groupName} asText={groupAsText} />
  const textClass = cn('min-w-0 truncate', variant === 'cell' ? 'text-sm' : 'text-base')

  let main
  if (recipe === null) main = <span className={textClass}>{entry.text}</span>
  else if (recipe.name === null) main = <span className={cn(textClass, 'text-muted-foreground')}>Kein Zugriff</span>
  else {
    const category = firstCategory(categories, recipe.id)
    main = (
      <Link
        to={`/recipes/${recipe.id}`}
        className={cn('flex min-w-0 items-center gap-1.5 underline-offset-2 hover:underline touch:min-h-10', textClass)}
      >
        {/* Without a category the dot keeps the neutral --cat-dot default. */}
        <span
          aria-hidden
          data-testid="planner-dot"
          {...(category ? categoryColorVars(category) : {})}
          className="size-2 shrink-0 rounded-full bg-cat-dot"
        />
        <span className="min-w-0 truncate">
          <TagText value={recipe.name} />
        </span>
      </Link>
    )
  }

  if (!groupAsText) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        {main}
        {group}
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-col">
      {main}
      {group}
    </div>
  )
}
