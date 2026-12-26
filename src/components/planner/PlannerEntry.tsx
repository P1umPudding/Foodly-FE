// One planned entry: a recipe (photo, linked name, category dot), a free text, or a recipe the user can no longer see
// („Kein Zugriff“, spec B-P); the last two have no photo. `cell` is the desktop week's card, `row` a line of the phone
// week and of the month's day list (#861, look: docs/design.md §4).
// Editing (#668): on the phone the whole entry is a button that opens it (the dialog has „Rezept öffnen“); on the
// desktop the entry is the recipe's link and „⋯“ opens it.
import { Link } from 'react-router'
import { cn } from '@postxl/ui-components'
import { Ellipsis } from 'lucide-react'
import type { MealPlanEntry } from '../../api/protocol'
import { useCategories, useTags } from '../../catalog/CatalogProvider'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { LOOSE_ROW, type SlotRow } from '../../planner/slots'
import { RecipeImage } from '../recipe/RecipeImage'
import { RecipeThumb } from '../recipe/RecipeThumb'
import { TagText } from '../TagText'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { EntryDot, entryText } from './EntryDot'
import { GroupMark } from './GroupMark'
import { SlotLabel } from './SlotLabel'

// The link's hit area is the whole entry (its positioned parent); the ring follows it, inset as the card clips.
const STRETCHED =
  'outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50 focus-visible:after:ring-inset'

export function PlannerEntry({
  entry,
  groupName,
  row,
  variant,
  photo = true,
  className,
  onEdit,
}: {
  entry: MealPlanEntry
  groupName: string | undefined
  row: SlotRow
  variant: 'cell' | 'row'
  /** A card's photo; only a cell's first entry has one. */
  photo?: boolean
  className?: string
  onEdit: () => void
}) {
  const categories = useCategories().list
  const tags = useTags().byId
  const tapToEdit = !useIsDesktop()
  // A tooltip never opens on touch, so a touch tablet's grid names the group as text too (design.md §7).
  const coarse = useCoarsePointer()
  const { recipe } = entry
  const readable = recipe !== null && recipe.name !== null

  // The group as the row shows it („Gruppe WG“), so the name holds the visible text (voice control).
  const groupText = entry.groupId === null ? '' : `, ${groupName === undefined ? 'Gruppe' : `Gruppe ${groupName}`}`
  const editLabel = `${entryText(entry, tags)}${groupText} bearbeiten`

  const text =
    recipe === null ? (
      entry.text
    ) : recipe.name === null ? (
      <span className="text-muted-foreground">Kein Zugriff</span>
    ) : (
      <TagText value={recipe.name} />
    )
  // Inside the phone's button a link can't be nested; the dialog's „Rezept öffnen“ takes its place.
  const linked = (className: string) =>
    readable && !tapToEdit ? (
      <Link to={`/recipes/${recipe.id}`} className={STRETCHED}>
        <span className={className}>{text}</span>
      </Link>
    ) : (
      <span className={className}>{text}</span>
    )
  // Without a category the dot keeps the neutral default.
  const dot = readable && <EntryDot entry={entry} categories={categories} className="size-2" />

  if (variant === 'cell') {
    const groupAsText = coarse
    return (
      <div
        className={cn(
          'group/entry relative flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card',
          readable && 'hover:bg-hover',
          className,
        )}
      >
        {photo && readable && recipe.mainImage !== null && (
          <div className="aspect-[16/10] shrink-0 overflow-hidden bg-muted">
            <RecipeImage
              image={recipe.mainImage}
              alt=""
              lazy
              className="size-full object-cover"
              fallbackClassName="size-full"
            />
          </div>
        )}
        <div className="px-2.5 pt-2 pb-1">
          {linked('line-clamp-3 text-sm leading-snug font-medium break-words hyphens-auto')}
          {entry.groupId !== null && groupAsText && (
            <div className="flex">
              <GroupMark name={groupName} asText />
            </div>
          )}
        </div>
        <div className="mt-auto flex min-h-6 items-center gap-1.5 pr-1 pb-1 pl-2.5">
          {dot}
          {entry.groupId !== null && !groupAsText && (
            // Above the stretched link, or its tooltip would never open.
            <span className="relative z-10 inline-flex">
              <GroupMark name={groupName} />
            </span>
          )}
          <EditButton label={editLabel} onClick={onEdit} />
        </div>
      </div>
    )
  }

  // Spans, not divs: on the phone this sits inside a button, which takes phrasing content only.
  const body = (
    <>
      {readable && <RecipeThumb image={recipe.mainImage} size="sm" lazy />}
      <span className="flex min-w-0 flex-1 flex-col">
        {/* „Überlegungen“ stand below their own heading. */}
        {row !== LOOSE_ROW && <SlotLabel name={row.name} look={row.look} className="text-xs text-muted-foreground" />}
        {linked('block truncate text-base font-medium')}
        {entry.groupId !== null && <GroupMark name={groupName} asText />}
      </span>
      {dot}
    </>
  )
  if (tapToEdit) {
    return (
      <TriggerButton
        variant="bare"
        aria-label={editLabel}
        onClick={onEdit}
        className={cn('flex min-h-12 min-w-0 items-center gap-3 rounded-md px-1 py-1 text-left', className)}
      >
        {body}
      </TriggerButton>
    )
  }
  return (
    <div
      className={cn(
        'group/entry relative flex min-h-12 min-w-0 items-center gap-3 rounded-md px-1 py-1',
        readable && 'hover:bg-hover',
        className,
      )}
    >
      {body}
      <EditButton label={editLabel} onClick={onEdit} />
    </div>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="ghost"
          size="iconXs"
          aria-label={label}
          onClick={onClick}
          className="relative z-10 ml-auto shrink-0 text-muted-foreground opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100 touch:size-10 touch:opacity-100"
        >
          <Ellipsis aria-hidden className="size-4" />
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>Bearbeiten</TooltipContent>
    </Tooltip>
  )
}
