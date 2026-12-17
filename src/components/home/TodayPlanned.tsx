// Start page section „Heute geplant“ (Planer P8, #671): today's plan entries, breakfast → lunch → dinner. Recipes as
// compact cards with their main image, free text as a plain line. Empty or failed: no section at all (the start page
// shows no error card per section). Reloads when the app comes back, the day may have changed meanwhile.
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { foodly } from '../../api'
import type { MealPlanEntry } from '../../api/protocol'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { localISODate } from '../../planner/dates'
import { MEAL_LABELS, groupByDayAndMeal } from '../../planner/grouping'
import { useOnReturn, usePlanEntries } from '../../planner/usePlanEntries'
import { GroupMark } from '../planner/GroupMark'
import { TileSkeleton } from '../list/ListSkeleton'
import { TagText } from '../TagText'
import { useRecipeImageSrc } from '../recipe/useRecipeImageSrc'
import { useImageFailed } from '../recipe/failedImages'
import { TILE_TITLE_TEXT } from '../recipe/RecipeTile'
import { HomeSection } from './HomeSection'

// Desktop: two big photo cards per row, the name over the photo (mockup `today-c`). Phone: the size of the „Zuletzt
// bearbeitet“ tiles below, so nothing shouts (mockup `todaySmall`).
const CARD_GRID = 'grid grid-cols-2 gap-5 phone:gap-x-3 phone:gap-y-5'

export function TodayPlanned() {
  const userId = useCurrentUserId()
  const [today, setToday] = useState(() => localISODate(new Date()))
  const plan = usePlanEntries({ from: today, to: today }, userId)
  const groups = useRequest(() => foodly.listGroups(), [userId])
  const { reload } = plan
  useOnReturn(
    useCallback(() => {
      setToday(localISODate(new Date()))
      reload()
    }, [reload]),
  )

  const entries = plan.status === 'ready' ? plan.data : []
  // A failed load hides the section like an empty day.
  const state = plan.status === 'loading' ? 'loading' : entries.length === 0 ? 'empty' : 'ready'
  const day = new Date(`${today}T00:00`)
  const meals = groupByDayAndMeal(entries, day, day)[0].meals.filter((m) => m.entries.length > 0)
  const groupName = (id: number) => groups.data?.find((g) => g.id === id)?.name

  return (
    <HomeSection
      title="Heute geplant"
      link={{ label: 'Wochenplan', to: '/planner' }}
      state={state}
      onRetry={plan.reload}
      skeleton={
        <div className={CARD_GRID}>
          {Array.from({ length: 2 }, (_, i) => (
            <TileSkeleton key={i} />
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {meals.map(({ meal, entries: ofMeal }) => {
          const cards = ofMeal.filter((e) => e.recipe?.name != null)
          const lines = ofMeal.filter((e) => e.recipe?.name == null)
          return (
            <div key={meal} className="flex flex-col gap-2">
              <h3 className="text-xs text-muted-foreground">{MEAL_LABELS[meal]}</h3>
              {cards.length > 0 && (
                <div className={CARD_GRID}>
                  {cards.map((e) => (
                    <TodayCard key={e.id} entry={e} groupName={e.groupId === null ? undefined : groupName(e.groupId)} />
                  ))}
                </div>
              )}
              {lines.map((e) => (
                <p key={e.id} className="flex min-w-0 flex-wrap items-center gap-x-2 break-words">
                  {/* A recipe the user may not open (shared to the group, not to them) is no link, as in the planner. */}
                  {e.recipe ? <span className="text-muted-foreground">Kein Zugriff</span> : <span>{e.text}</span>}
                  {e.groupId !== null && <GroupMark name={groupName(e.groupId)} asText />}
                </p>
              ))}
            </div>
          )
        })}
      </div>
    </HomeSection>
  )
}

// A planned recipe: its main image (or the quiet typographic placeholder, as RecipeTile) and its name. The entry carries
// only id, name and image, so no time or rating as on the other tiles.
function TodayCard({ entry, groupName }: { entry: MealPlanEntry; groupName: string | undefined }) {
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
              className="absolute inset-x-0 bottom-0 line-clamp-2 bg-linear-to-t from-black/70 to-transparent px-4 pt-8 pb-3 text-lg font-bold tracking-[-0.015em] break-words text-white phone:hidden"
            >
              <TagText value={name} size="lg" />
            </span>
          </>
        ) : (
          <div className="flex h-full items-end p-4 transition-colors group-hover:bg-foreground/5">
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
          <span
            className={`line-clamp-2 break-words hyphens-auto font-bold tracking-[-0.015em] ${TILE_TITLE_TEXT} sr-only phone:not-sr-only`}
          >
            <TagText value={name} size="lg" />
          </span>
        )}
        {entry.groupId !== null && <GroupMark name={groupName} asText />}
      </div>
    </Link>
  )
}
