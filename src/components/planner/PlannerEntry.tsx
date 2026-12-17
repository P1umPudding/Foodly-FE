// One planned entry: a recipe (category dot + linked name), a free text, or a recipe the user can no longer see
// („Kein Zugriff“, spec B-P). `cell` is the desktop grid's compact line, `row` the phone list's with a meta line.
// Editing (#668): on the phone the whole entry is a button that opens it (the dialog has „Rezept öffnen“); on the
// desktop the name keeps its link and „⋯“ beside it opens the entry.
import { Link } from 'react-router'
import { cn } from '@postxl/ui-components'
import { Ellipsis } from 'lucide-react'
import type { MealPlanEntry } from '../../api/protocol'
import { useCategories, useTags } from '../../catalog/CatalogProvider'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { categoryColorVars, firstCategory } from '../../lib/categoryColor'
import { TagText } from '../TagText'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { entryText } from './EntryDot'
import { GroupMark } from './GroupMark'

export function PlannerEntry({
  entry,
  groupName,
  variant,
  onEdit,
}: {
  entry: MealPlanEntry
  groupName: string | undefined
  variant: 'cell' | 'row'
  onEdit: () => void
}) {
  const categories = useCategories().list
  const tags = useTags().byId
  const desktop = useIsDesktop()
  const tapToEdit = !desktop
  // A tooltip never opens on touch, so a touch tablet's grid names the group as text too (design.md §7).
  const coarse = useCoarsePointer()
  const groupAsText = variant === 'row' || coarse
  const { recipe } = entry
  const group = entry.groupId === null ? null : <GroupMark name={groupName} asText={groupAsText} />
  const textClass = cn('min-w-0 truncate', variant === 'cell' ? 'text-sm' : 'text-base')

  // The group as the row shows it („Gruppe WG“), so the name holds the visible text (voice control).
  const groupText = entry.groupId === null ? '' : `, ${groupName === undefined ? 'Gruppe' : `Gruppe ${groupName}`}`
  const editLabel = `${entryText(entry, tags)}${groupText} bearbeiten`

  let main
  if (recipe === null) main = <span className={textClass}>{entry.text}</span>
  else if (recipe.name === null) main = <span className={cn(textClass, 'text-muted-foreground')}>Kein Zugriff</span>
  else {
    const category = firstCategory(categories, recipe.id)
    const name = (
      <>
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
      </>
    )
    // Inside the phone's button a link can't be nested; the dialog's „Rezept öffnen“ takes its place.
    main = tapToEdit ? (
      <span className={cn('flex min-w-0 items-center gap-1.5', textClass)}>{name}</span>
    ) : (
      <Link
        to={`/recipes/${recipe.id}`}
        className={cn('flex min-w-0 items-center gap-1.5 underline-offset-2 hover:underline touch:min-h-10', textClass)}
      >
        {name}
      </Link>
    )
  }

  // Spans, not divs: on the phone this sits inside a button, which takes phrasing content only.
  const body = groupAsText ? (
    <span className="flex min-w-0 flex-col">
      {main}
      {group}
    </span>
  ) : (
    <span className="flex min-w-0 items-center gap-1">
      {main}
      {group}
    </span>
  )

  if (tapToEdit) {
    return (
      <TriggerButton
        variant="bare"
        aria-label={editLabel}
        onClick={onEdit}
        className="-mx-1 flex min-h-10 min-w-0 flex-col justify-center rounded-md px-1 text-left"
      >
        {body}
      </TriggerButton>
    )
  }
  return (
    <div className="group/entry flex min-w-0 items-center justify-between gap-1">
      {body}
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            variant="ghost"
            size="iconXs"
            aria-label={editLabel}
            onClick={onEdit}
            className="shrink-0 text-muted-foreground opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100 touch:size-10 touch:opacity-100"
          >
            <Ellipsis aria-hidden className="size-4" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>Bearbeiten</TooltipContent>
      </Tooltip>
    </div>
  )
}
