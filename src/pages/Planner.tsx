// „Planer“ (Phase 10, #664–#666): the week or month of the URL's date, filtered by plan in the FE. The week is a 7 × 3
// grid on the desktop and a list of days with sticky heads on the phone; the month is a grid whose selected day (the
// URL's date) is listed below it. „Einplanen“ (#667) and „Eintrag bearbeiten“ (#668) share one dialog.
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarDays } from 'lucide-react'
import { foodly } from '../api'
import type { Meal, MealPlanCopyResult, MealPlanEntry } from '../api/protocol'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { Button, toast } from '@postxl/ui-components'
import {
  ENTRY_GONE,
  PlanEntryDialog,
  type PlanEntryTarget,
  type PlanTarget,
} from '../components/planner/PlanEntryDialog'
import { CopyWeekDialog } from '../components/planner/CopyWeekDialog'
import { DayMeals } from '../components/planner/DayMeals'
import { MonthGrid } from '../components/planner/MonthGrid'
import { PlanFilter } from '../components/planner/PlanFilter'
import { PlannerHeader } from '../components/planner/PlannerHeader'
import { Page } from '../components/shell/Page'
import { PlannerSkeleton } from '../components/planner/PlannerSkeleton'
import { WeekGrid } from '../components/planner/WeekGrid'
import { WeekList } from '../components/planner/WeekList'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useOffline } from '../hooks/useOffline'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'
import {
  addDays,
  daysBetween,
  formatDayLabel,
  formatRangeTitle,
  localISODate,
  monthGridRange,
  parseISODate,
  sameMonth,
  stepMonth,
  toISORange,
  weekRange,
} from '../planner/dates'
import { groupByDayAndMeal, MEAL_LABELS } from '../planner/grouping'
import { PlanRecipesProvider } from '../planner/planRecipes'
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

  const { view } = state
  // The month loads its whole grid, the neighbouring months' days at its edges included (spec „Daten je Ansicht“).
  const range = view === 'month' ? monthGridRange(state.date) : weekRange(state.date)
  const entries = usePlanEntries(toISORange(range), userId)
  const { reload } = entries
  const refresh = useCallback(() => {
    setToday(todayISO())
    reload()
  }, [reload])
  useOnReturn(refresh)

  // Every step is a history entry, so Back returns to the previous period. A step to the same URL („Heute“ on today's
  // week) replaces, so Back never seems to do nothing; so does picking another day of the shown month.
  const go = (next: Partial<PlannerState>, replace = false) => {
    const search = plannerSearch({ ...state, plan, ...next })
    setParams(search, { replace: replace || search === `?${params.toString()}` })
  }
  const step = (by: number) =>
    go({ date: view === 'month' ? stepMonth(state.date, by, todayDate) : addDays(state.date, 7 * by) })
  const select = (date: Date) => go({ date }, sameMonth(date, state.date))

  // „Einplanen“ (#667) and „Eintrag bearbeiten“ (#668): keyed per opening, so each open starts fresh. A new entry's
  // plan comes from the filter („Alle“ plans for oneself).
  const [dialog, setDialog] = useState<{ key: number; target: PlanEntryTarget } | null>(null)
  const openDialog = (target: PlanEntryTarget) => setDialog((d) => ({ key: (d?.key ?? 0) + 1, target }))
  const openPlan = (date: Date, meal: Meal) =>
    openDialog({ preset: { date, meal, plan: plan === 'all' ? 'me' : plan } })
  const openEdit = (entry: MealPlanEntry) => openDialog({ entry })
  // Radix returns focus to the entry's button, which the reload then removes after a delete or a move out of the cell:
  // focus would fall to the page, so it goes to the shown period instead. After a copy it is the week's ⋯, which the
  // reload disables for a moment.
  const periodRef = useRef<HTMLElement>(null)
  const refocus = useRef<RefObject<HTMLElement | null> | null>(null)
  const closeDialog = (message?: () => void) => {
    setDialog(null)
    refocus.current = periodRef
    reload()
    message?.()
  }
  useEffect(() => {
    const target = refocus.current
    if (!target || !entries.data) return
    refocus.current = null
    if (!document.activeElement || document.activeElement === document.body) target.current?.focus()
  }, [entries.data])

  // „Woche kopieren …“ (#670) from the week head's ⋯; the menu's trigger takes focus back when the dialog closes.
  const offline = useOffline()
  const weekMenuRef = useRef<HTMLButtonElement>(null)
  // The week as it was when the dialog opened; Back or any other change of the shown period closes the dialog.
  const [copying, setCopying] = useState<{ key: number; weekStart: Date; entries: MealPlanEntry[] } | null>(null)
  const shownPeriod = `${view}/${localISODate(range.from)}`
  useEffect(() => {
    setCopying(null)
  }, [shownPeriod])
  const openCopy = () => {
    if (entries.data) {
      const data = entries.data
      setCopying((c) => ({ key: (c?.key ?? 0) + 1, weekStart: range.from, entries: data }))
    }
  }
  const onCopied = ({ data, skipped }: MealPlanCopyResult, targetFrom: Date, copiedPlan: PlanTarget) => {
    setCopying(null)
    refocus.current = weekMenuRef
    reload()
    const copied = data.length === 1 ? '1 Eintrag kopiert' : `${data.length} Einträge kopiert`
    const skippedText = skipped > 0 ? `, ${skipped} übersprungen (für die Gruppe nicht sichtbar)` : ''
    toast.success(`${copied}${skippedText}`, {
      // The toast outlives this render: the target week is built from the URL as it is when „Ansehen“ is tapped.
      // A filter on another plan would hide the copies, so it switches to the copied plan („Alle“ shows them anyway).
      action: {
        label: 'Ansehen',
        onClick: () =>
          setParams((p) => {
            const s = parsePlannerState(p, todayDate)
            return plannerSearch({ ...s, view: 'week', date: targetFrom, plan: s.plan === 'all' ? 'all' : copiedPlan })
          }),
      },
    })
  }

  const shown = entries.data ? filterEntries(entries.data, plan) : []
  const days = groupByDayAndMeal(shown, range.from, range.to)
  const selected = localISODate(state.date)
  const selectedDay = days.find((d) => d.iso === selected)
  const loading = entries.status === 'loading' || (waitingForGroups && entries.status === 'ready')
  const ready = entries.status === 'ready' && !waitingForGroups

  return (
    // One recipe cache for every day's nutrition while the planner is open (#777).
    <PlanRecipesProvider>
      <Page className="pb-10 phone:pb-24">
        <h1 className="sr-only">Planer</h1>
        <div className="flex flex-col gap-4">
          <PlannerHeader
            title={formatRangeTitle(view, state.date)}
            view={view}
            onViewChange={(v) => go({ view: v })}
            onToday={() => go({ date: todayDate }, view === 'month' && sameMonth(todayDate, state.date))}
            onPrevious={() => step(-1)}
            onNext={() => step(1)}
            // Only once the week has loaded: the dialog needs its entries to know whether there is anything to copy.
            weekMenu={view === 'week' ? { onCopyWeek: openCopy, ready } : undefined}
            offline={offline}
            menuRef={weekMenuRef}
          />
          <PlanFilter value={plan} groups={groups.data ?? []} onChange={(p) => go({ plan: p })} />

          <section
            ref={periodRef}
            tabIndex={-1}
            aria-label={view === 'month' ? 'Monat' : 'Woche'}
            aria-busy={loading}
            className="outline-none"
          >
            {loading && <PlannerSkeleton view={view} days={daysBetween(range.from, range.to) + 1} />}
            {entries.status === 'error' && (
              <ErrorState
                title="Plan konnte nicht geladen werden"
                description={userErrorText(entries.error)}
                onRetry={reload}
              />
            )}
            {/* The month keeps its grid when empty: it is the way to pick a day and to step through months. */}
            {ready && view === 'week' && shown.length === 0 && (
              <EmptyState
                icon={CalendarDays}
                title="Noch nichts geplant"
                action={
                  <Button size="sm" className="touch:h-10" onClick={() => openPlan(todayDate, 'dinner')}>
                    Rezept einplanen
                  </Button>
                }
              />
            )}
            {ready && view === 'week' && shown.length > 0 && (
              <WeekView days={days} today={today} groups={groups.data ?? []} onAdd={openPlan} onEdit={openEdit} />
            )}
            {ready && view === 'month' && (
              <div className="flex flex-col gap-4">
                <MonthGrid
                  days={days}
                  month={state.date.getMonth()}
                  title={formatRangeTitle('month', state.date)}
                  today={today}
                  selected={selected}
                  onSelect={select}
                />
                {selectedDay && (
                  <section aria-labelledby="planner-selected-day">
                    <h3
                      id="planner-selected-day"
                      className="flex items-center gap-2 text-sm font-semibold tabular-nums"
                    >
                      {formatDayLabel(selectedDay.date)}
                      {/* Its own text, so the region's name reads „Mi 16.12., Heute“ (names are built from trimmed parts). */}
                      {selected === today && (
                        <>
                          <span className="sr-only">, Heute</span>
                          <span aria-hidden className="rounded-full bg-sidebar-accent px-2 py-0.5 text-xs font-medium">
                            Heute
                          </span>
                        </>
                      )}
                    </h3>
                    <DayMeals
                      day={selectedDay}
                      groups={groups.data ?? []}
                      onAdd={(meal) => openPlan(selectedDay.date, meal)}
                      onEdit={openEdit}
                    />
                  </section>
                )}
              </div>
            )}
          </section>
        </div>
        {dialog && (
          <PlanEntryDialog
            key={dialog.key}
            open
            {...dialog.target}
            groups={groups.data ?? []}
            onClose={() => setDialog(null)}
            onSaved={(entry) =>
              closeDialog(() => {
                // Planned or moved out of the shown period or plan: say so, or it looks like nothing happened.
                const { from, to } = toISORange(range)
                const shownHere = entry.date >= from && entry.date <= to && filterEntries([entry], plan).length > 0
                if (shownHere) return
                const day = parseISODate(entry.date)
                const verb = dialog.target.entry ? 'Verschoben' : 'Eingeplant'
                toast.success(`${verb}: ${day ? formatDayLabel(day) : entry.date}, ${MEAL_LABELS[entry.meal]}`)
              })
            }
            onDeleted={() => closeDialog(() => toast.success('Eintrag gelöscht'))}
            onGone={() => closeDialog(() => toast.error(ENTRY_GONE))}
          />
        )}
        {copying && (
          <CopyWeekDialog
            key={copying.key}
            open
            weekStart={copying.weekStart}
            entries={copying.entries}
            groups={groups.data ?? []}
            plan={plan === 'all' ? 'me' : plan}
            returnFocusTo={weekMenuRef}
            onClose={() => setCopying(null)}
            onCopied={onCopied}
          />
        )}
      </Page>
    </PlanRecipesProvider>
  )
}
