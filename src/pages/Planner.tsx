// „Planer“ (Phase 10, P3a #664): the week of the URL's date as a plain list per day, filtered by plan in the FE. The
// layout (grid on the desktop, sticky days on the phone) follows with P3b, the month with P4, planning with P5.
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarDays, Users } from 'lucide-react'
import { foodly } from '../api'
import type { Group, MealPlanEntry } from '../api/protocol'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { DemoHint } from '../components/DemoHint'
import { TagText } from '../components/TagText'
import { PlanFilter } from '../components/planner/PlanFilter'
import { PlannerHeader } from '../components/planner/PlannerHeader'
import { Page } from '../components/shell/Page'
import { PlannerSkeleton } from '../components/planner/PlannerSkeleton'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'
import {
  addDays,
  formatDayLabel,
  formatRangeTitle,
  localISODate,
  parseISODate,
  toISORange,
  weekRange,
} from '../planner/dates'
import { MEAL_LABELS, groupByDayAndMeal } from '../planner/grouping'
import { usePlanEntries, useOnReturn } from '../planner/usePlanEntries'
import { effectivePlan, filterEntries, parsePlannerState, plannerSearch, type PlannerState } from '../planner/urlState'

const todayISO = () => localISODate(new Date())

export function Planner() {
  const userId = useCurrentUserId()
  const [params, setParams] = useSearchParams()
  // „Heute“ is computed again whenever the page comes back (useOnReturn), e.g. after midnight.
  const [today, setToday] = useState(todayISO)
  const todayDate = parseISODate(today) as Date
  const state = parsePlannerState(params, todayDate)

  const groups = useRequest(() => foodly.listGroups(), [userId])
  // Failed groups count as none: a group filter then falls back to every plan instead of an empty week.
  const groupIds = groups.status === 'loading' ? null : (groups.data ?? []).map((g) => g.id)
  const plan = effectivePlan(state.plan, groupIds)
  // A group filter waits for the groups, so an unknown id doesn't flash an empty week before it falls back.
  const waitingForGroups = typeof plan === 'number' && groupIds === null

  const week = weekRange(state.date)
  const entries = usePlanEntries(toISORange(week), userId)
  const { reload } = entries
  const refresh = useCallback(() => {
    setToday(todayISO())
    reload()
  }, [reload])
  useOnReturn(refresh)

  // Every step is a history entry, so Back returns to the previous week.
  // Only the week exists until P4 (#666), so a `view=month` link shows and keeps the week. A step to the same URL
  // („Heute“ on today's week) replaces, so Back never seems to do nothing.
  const go = (next: Partial<PlannerState>) => {
    const search = plannerSearch({ ...state, view: 'week', plan, ...next })
    setParams(search, { replace: search === `?${params.toString()}` })
  }

  const shown = entries.data ? filterEntries(entries.data, plan) : []

  return (
    <Page className="pb-10 phone:pb-24">
      <h1 className="sr-only">Planer</h1>
      <div className="flex flex-col gap-4">
        <PlannerHeader
          title={formatRangeTitle('week', state.date)}
          view="week"
          onViewChange={(view) => go({ view })}
          onToday={() => go({ date: todayDate })}
          onPrevious={() => go({ date: addDays(state.date, -7) })}
          onNext={() => go({ date: addDays(state.date, 7) })}
        />
        <PlanFilter value={plan} groups={groups.data ?? []} onChange={(p) => go({ plan: p })} />
        <DemoHint feature="mealPlan" />

        <section aria-label="Woche" aria-busy={entries.status === 'loading' || waitingForGroups}>
          {(entries.status === 'loading' || (waitingForGroups && entries.status === 'ready')) && <PlannerSkeleton />}
          {entries.status === 'error' && (
            <ErrorState
              title="Plan konnte nicht geladen werden"
              description={userErrorText(entries.error)}
              onRetry={reload}
            />
          )}
          {entries.status === 'ready' && !waitingForGroups && shown.length === 0 && (
            <EmptyState icon={CalendarDays} title="Noch nichts geplant" />
          )}
          {entries.status === 'ready' && !waitingForGroups && shown.length > 0 && (
            <WeekList entries={shown} from={week.from} to={week.to} today={today} groups={groups.data ?? []} />
          )}
        </section>
      </div>
    </Page>
  )
}

function WeekList({
  entries,
  from,
  to,
  today,
  groups,
}: {
  entries: MealPlanEntry[]
  from: Date
  to: Date
  today: string
  groups: Group[]
}) {
  return (
    <ol className="flex flex-col gap-5">
      {groupByDayAndMeal(entries, from, to).map((day) => {
        const meals = day.meals.filter((m) => m.entries.length > 0)
        return (
          <li key={day.iso} aria-current={day.iso === today ? 'date' : undefined} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold tabular-nums">
              {formatDayLabel(day.date)}
              {day.iso === today && <span className="ml-2 font-normal text-muted-foreground">Heute</span>}
            </h3>
            {meals.length === 0 && <p className="text-sm text-muted-foreground">Nichts geplant</p>}
            {meals.map(({ meal, entries: ofMeal }) => (
              <div key={meal} className="flex gap-3 text-sm">
                <span className="w-20 shrink-0 text-muted-foreground">{MEAL_LABELS[meal]}</span>
                <ul className="flex min-w-0 flex-col gap-1">
                  {ofMeal.map((e) => (
                    <li key={e.id} className="min-w-0">
                      <EntryText entry={e} />
                      {e.groupId !== null && <GroupLabel name={groups.find((g) => g.id === e.groupId)?.name} />}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </li>
        )
      })}
    </ol>
  )
}

function EntryText({ entry }: { entry: MealPlanEntry }) {
  if (entry.recipe === null) return <span>{entry.text}</span>
  if (entry.recipe.name === null) return <span className="text-muted-foreground">Kein Zugriff</span>
  return (
    <Link to={`/recipes/${entry.recipe.id}`} className="underline-offset-2 hover:underline">
      <TagText value={entry.recipe.name} />
    </Link>
  )
}

function GroupLabel({ name }: { name: string | undefined }) {
  return (
    <span className="ml-2 inline-flex items-center gap-1 text-muted-foreground">
      <Users aria-hidden className="size-3.5" />
      {name ?? 'Gruppe'}
    </span>
  )
}
