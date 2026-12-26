// Start page section „Heute geplant“ (Planer P8, #671): today's plan entries in the order of the slots. Recipes as
// compact cards with their main image, free text as a plain line. Empty or failed: no section at all (the start page
// shows no error card per section). Reloads when the app comes back, the day may have changed meanwhile.
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { foodly } from '../../api'
import type { MealPlanEntry } from '../../api/protocol'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { localISODate } from '../../planner/dates'
import { groupByDayAndSlot } from '../../planner/grouping'
import { LOOSE_ROW, slotRows, type SlotRow } from '../../planner/slots'
import { useMealSlots, useOnReturn, usePlanEntries, useUnknownSlots } from '../../planner/usePlanEntries'
import { GroupMark } from '../planner/GroupMark'
import { SlotLabel } from '../planner/SlotLabel'
import { Skeleton } from '../Skeleton'
import { TagText } from '../TagText'
import { useRecipeImageSrc } from '../recipe/useRecipeImageSrc'
import { useImageFailed } from '../recipe/failedImages'
import { TILE_TITLE_TEXT } from '../recipe/RecipeTile'
import { HomeSection } from './HomeSection'

// Desktop: two big photo cards per row, the name over the photo (mockup `today-c`). Phone: the size of the „Zuletzt
// bearbeitet“ tiles below, so nothing shouts (mockup `todaySmall`).
const CARD_GRID = 'grid grid-cols-2 gap-5 phone:gap-x-3 phone:gap-y-5'

// Entries without a slot come last, each labelled for itself (#846).
const CONSIDERED: SlotRow = { ...LOOSE_ROW, name: 'Überlegung' }
const UNKNOWN: SlotRow = { ...LOOSE_ROW, name: 'Ohne Slot' }

export function TodayPlanned() {
  const userId = useCurrentUserId()
  const [today, setToday] = useState(() => localISODate(new Date()))
  const plan = usePlanEntries({ from: today, to: today }, userId)
  const groups = useRequest(() => foodly.listGroups(), [userId])
  const slots = useMealSlots(userId)
  const { reload: reloadPlan } = plan
  const { reload: reloadSlots } = slots
  const reload = useCallback(() => {
    reloadPlan()
    reloadSlots()
  }, [reloadPlan, reloadSlots])
  useUnknownSlots(plan.data, slots.data, reload)
  useOnReturn(
    useCallback(() => {
      setToday(localISODate(new Date()))
      reload()
    }, [reload]),
  )

  const entries = plan.status === 'ready' ? plan.data : []
  // A failed load hides the section like an empty day. The slots are only waited for when there is something to show.
  const state =
    plan.status === 'loading' || (entries.length > 0 && slots.status === 'loading')
      ? 'loading'
      : entries.length === 0 || slots.status === 'error'
        ? 'empty'
        : 'ready'
  const day = new Date(`${today}T00:00`)
  const rows = slotRows(
    slots.data ?? [],
    'all',
    (groups.data ?? []).map((g) => g.id),
  )
  const items = groupByDayAndSlot(entries, rows, day, day)[0].rows.flatMap(({ row, entries: inRow }) =>
    inRow.map((entry) => ({ row: entry.slotId === null ? CONSIDERED : row === LOOSE_ROW ? UNKNOWN : row, entry })),
  )
  const groupName = (id: number) => groups.data?.find((g) => g.id === id)?.name

  return (
    <HomeSection
      title="Heute geplant"
      link={{ label: 'Wochenplan', to: '/planner' }}
      state={state}
      onRetry={reload}
      skeleton={
        // One row of cards in the card's own shape (no title line below on the desktop).
        <div className={CARD_GRID}>
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton
              key={i}
              data-testid="today-skeleton"
              className="aspect-[16/9] w-full rounded-lg phone:aspect-[4/3]"
            />
          ))}
        </div>
      }
    >
      {/* One grid for the whole day: recipes as cards with their slot on them (mockup `today-c`), free text and
          recipes without access as a full-width line, all in slot and then `position` order. */}
      <div className={CARD_GRID}>
        {items.map(({ row, entry: e }) => {
          const group = e.groupId === null ? undefined : groupName(e.groupId)
          if (e.recipe?.name != null) return <TodayCard key={e.id} entry={e} row={row} groupName={group} />
          return (
            <p key={e.id} className="col-span-2 flex min-w-0 flex-wrap items-baseline gap-x-2 break-words">
              <SlotLabel name={row.name} look={row.look} className="text-xs text-muted-foreground" />
              {/* A recipe the user may not open (shared to the group, not to them) is no link, as in the planner. */}
              {e.recipe ? <span className="text-muted-foreground">Kein Zugriff</span> : <span>{e.text}</span>}
              {e.groupId !== null && <GroupMark name={group} asText />}
            </p>
          )
        })}
      </div>
    </HomeSection>
  )
}

// A planned recipe: its main image (or the quiet typographic placeholder, as RecipeTile), its slot and its name. The
// entry carries only id, name and image, so no time or rating as on the other tiles.
function TodayCard({ entry, row, groupName }: { entry: MealPlanEntry; row: SlotRow; groupName: string | undefined }) {
  const recipe = entry.recipe!
  const src = useRecipeImageSrc(recipe.mainImage)
  const { failed, onError } = useImageFailed(src)
  const photo = failed ? null : src
  const name = recipe.name ?? ''
  return (
    <Link
      to={`/recipes/${recipe.id}`}
      className="group flex min-w-0 flex-col gap-2 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="relative aspect-[16/9] overflow-hidden rounded-lg bg-muted phone:aspect-[4/3]">
        {photo !== null ? (
          <>
            <img
              src={photo}
              alt=""
              loading="lazy"
              onError={onError}
              className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
            />
            {/* Desktop: the name on the photo, over a dark fade so it reads on any picture. */}
            <span
              aria-hidden
              className="absolute inset-x-0 bottom-0 flex flex-col bg-linear-to-t from-black/70 to-transparent px-4 pt-8 pb-3 phone:hidden"
            >
              {/* Muted on the photo: white with less opacity, the muted token would not read on the dark fade. */}
              <SlotLabel name={row.name} look={row.look} className="text-xs text-white/75" />
              <span className="line-clamp-2 text-lg font-bold tracking-[-0.015em] break-words text-white">
                <TagText value={name} size="lg" />
              </span>
            </span>
          </>
        ) : (
          <div className="flex h-full flex-col justify-end gap-1 p-4 transition-colors group-hover:bg-foreground/5">
            <SlotLabel name={row.name} look={row.look} className="text-xs text-muted-foreground" />
            <span
              data-testid="today-type-name"
              className="line-clamp-3 break-words hyphens-auto text-[22px] leading-[1.15] font-[750] tracking-[-0.02em] text-muted-foreground phone:text-[17px]"
            >
              <TagText value={name} size="lg" />
            </span>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        {photo !== null && (
          // Below the photo on the phone; on the desktop for screen readers only (the overlay is aria-hidden).
          <>
            <SlotLabel
              name={row.name}
              look={row.look}
              className="sr-only text-xs text-muted-foreground phone:not-sr-only"
            />
            <span
              className={`line-clamp-2 break-words hyphens-auto font-bold tracking-[-0.015em] ${TILE_TITLE_TEXT} sr-only phone:not-sr-only`}
            >
              <TagText value={name} size="lg" />
            </span>
          </>
        )}
        {entry.groupId !== null && <GroupMark name={groupName} asText />}
      </div>
    </Link>
  )
}
