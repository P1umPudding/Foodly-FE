// „Planer“ (Phase 10, #664/#665): the week of the URL's date, filtered by plan in the FE: a 7 × 3 grid on the desktop,
// a list of days with sticky heads on the phone. The month follows with P4, planning with P5.
import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarDays } from 'lucide-react'
import { foodly } from '../api'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { DemoHint } from '../components/DemoHint'
import { PlanFilter } from '../components/planner/PlanFilter'
import { PlannerHeader } from '../components/planner/PlannerHeader'
import { Page } from '../components/shell/Page'
import { PlannerSkeleton } from '../components/planner/PlannerSkeleton'
import { WeekGrid } from '../components/planner/WeekGrid'
import { WeekList } from '../components/planner/WeekList'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'
import { addDays, formatRangeTitle, localISODate, parseISODate, toISORange, weekRange } from '../planner/dates'
import { groupByDayAndMeal } from '../planner/grouping'
import { usePlanEntries, useOnReturn } from '../planner/usePlanEntries'
import { effectivePlan, filterEntries, parsePlannerState, plannerSearch, type PlannerState } from '../planner/urlState'

const todayISO = () => localISODate(new Date())

export function Planner() {
  const desktop = useIsDesktop()
  const WeekView = desktop ? WeekGrid : WeekList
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
            <WeekView days={groupByDayAndMeal(shown, week.from, week.to)} today={today} groups={groups.data ?? []} />
          )}
        </section>
      </div>
    </Page>
  )
}
