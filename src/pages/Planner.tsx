// „Planer“ (Phase 10, #664–#666): the week or month of the URL's date, filtered by plans in the FE. The week is a grid of
// days and slots (#845) of cards on the desktop and a list of days with sticky heads on the phone; the month is a grid
// whose selected day (the URL's date) is listed below it. „Einplanen“ (#667) and „Eintrag bearbeiten“ (#668) share one dialog.
import { lazy, Suspense, type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarDays } from 'lucide-react'
import { foodly } from '../api'
import type { MealPlanCopyResult, MealPlanEntry, MealPlanRange, MealSlot } from '../api/protocol'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { Button, toast } from '@postxl/ui-components'
import { ENTRY_GONE, PlanEntryDialog, type PlanEntryTarget } from '../components/planner/PlanEntryDialog'
import { CopyWeekDialog } from '../components/planner/CopyWeekDialog'
import { DayMeals } from '../components/planner/DayMeals'
import { MonthGrid } from '../components/planner/MonthGrid'
import { PlanSelect } from '../components/planner/PlanSelect'
import { PlannerHeader } from '../components/planner/PlannerHeader'
import { SlotsDialog } from '../components/planner/SlotsDialog'
import { Page } from '../components/shell/Page'
import { TodayBadge } from '../components/planner/TodayBadge'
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
import { groupByDayAndSlot } from '../planner/grouping'
import { PlanRecipesProvider } from '../planner/planRecipes'
import { planForRow, slotRows, type SlotRow } from '../planner/slots'
import { useMealSlots, useOnReturn, usePlanEntries, useUnknownSlots } from '../planner/usePlanEntries'
import {
  effectivePlans,
  filterEntries,
  parsePlannerState,
  plannerSearch,
  presetPlan,
  type PlannerState,
  type PlanTarget,
} from '../planner/urlState'

// Loaded on first use, like the recipe page's „Auf Einkaufsliste“.
const PlanToListDialog = lazy(() =>
  import('../components/planner/PlanToListDialog').then((m) => ({ default: m.PlanToListDialog })),
)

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
  // Failed groups can't be told from unknown ones: a filter with any group then shows every plan instead of hiding that
  // group's entries. The URL keeps the filter for the next try (`go`).
  const groupsFailed = groups.status === 'error'
  const groupIds = groups.status === 'loading' ? null : (groups.data ?? []).map((g) => g.id)
  const hasGroup = state.plans !== 'all' && state.plans.some((p) => p !== 'me')
  const plans = groupsFailed && hasGroup ? 'all' : effectivePlans(state.plans, groupIds)
  // A group filter waits for the groups, so an unknown id doesn't flash an empty week before it falls back.
  const waitingForGroups = groupIds === null && hasGroup

  const { view } = state
  // The month loads its whole grid, the neighbouring months' days at its edges included (spec „Daten je Ansicht“).
  const range = view === 'month' ? monthGridRange(state.date) : weekRange(state.date)
  const entries = usePlanEntries(toISORange(range), userId)
  const slots = useMealSlots(userId)
  const { reload: reloadEntries } = entries
  const { reload: reloadSlots } = slots
  const reload = useCallback(() => {
    reloadEntries()
    reloadSlots()
  }, [reloadEntries, reloadSlots])
  useUnknownSlots(entries.data, slots.data, reload)
  const refresh = useCallback(() => {
    setToday(todayISO())
    reload()
  }, [reload])
  useOnReturn(refresh)

  // Every step is a history entry, so Back returns to the previous period. A step to the same URL („Heute“ on today's
  // week) replaces, so Back never seems to do nothing; so does picking another day of the shown month.
  const go = (next: Partial<PlannerState>, replace = false) => {
    const search = plannerSearch({ ...state, plans: groupsFailed ? state.plans : plans, ...next })
    setParams(search, { replace: replace || search === `?${params.toString()}` })
  }
  const step = (by: number) =>
    go({ date: view === 'month' ? stepMonth(state.date, by, todayDate) : addDays(state.date, 7 * by) })
  const select = (date: Date) => go({ date }, sameMonth(date, state.date))

  // „Einplanen“ (#667) and „Eintrag bearbeiten“ (#668): keyed per opening, so each open starts fresh. A new entry's
  // plan comes from the filter.
  const [dialog, setDialog] = useState<{ key: number; target: PlanEntryTarget } | null>(null)
  const openDialog = (target: PlanEntryTarget) => setDialog((d) => ({ key: (d?.key ?? 0) + 1, target }))
  const openPlan = (date: Date, row?: SlotRow) => {
    const plan = presetPlan(plans)
    openDialog({ preset: { date, slot: row?.name, plan: row ? planForRow(row, plan) : plan } })
  }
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
  type Copying = { key: number; weekStart: Date; entries: MealPlanEntry[]; slots: MealSlot[] }
  const [copying, setCopying] = useState<Copying | null>(null)
  // „Einkaufsliste erstellen“ (#862): the shown week, this week from today on.
  const shoppingRef = useRef<HTMLButtonElement>(null)
  const [shopping, setShopping] = useState<{ range: MealPlanRange; plan: PlanTarget } | null>(null)
  const openShopping = () => {
    const { from, to } = toISORange(range)
    setShopping({ range: { from: from <= today && today <= to ? today : from, to }, plan: presetPlan(plans) })
  }
  // „Slots verwalten …“ (#848), from the same ⋯.
  const [managing, setManaging] = useState(false)
  const shownPeriod = `${view}/${localISODate(range.from)}`
  useEffect(() => {
    setCopying(null)
    setShopping(null)
    setManaging(false)
  }, [shownPeriod])
  const openCopy = () => {
    if (entries.data && slots.data) {
      const week = { weekStart: range.from, entries: entries.data, slots: slots.data }
      setCopying((c) => ({ key: (c?.key ?? 0) + 1, ...week }))
    }
  }
  // setParams hands its callback the params of the render it comes from, and the toast outlives many.
  const latestSetParams = useRef(setParams)
  useEffect(() => {
    latestSetParams.current = setParams
  }, [setParams])
  const onCopied = ({ data, skipped }: MealPlanCopyResult, targetFrom: Date, copiedPlan: PlanTarget) => {
    setCopying(null)
    refocus.current = weekMenuRef
    reload()
    const copied = data.length === 1 ? '1 Eintrag kopiert' : `${data.length} Einträge kopiert`
    const skippedText =
      skipped > 0 ? `, ${skipped} übersprungen (für ${copiedPlan === 'me' ? 'dich' : 'die Gruppe'} nicht sichtbar)` : ''
    toast.success(`${copied}${skippedText}`, {
      // The toast outlives this render: the target week is built from the URL as it is when „Ansehen“ is tapped.
      // A filter on another plan would hide the copies, so the copied plan joins the selection (#900).
      action: {
        label: 'Ansehen',
        onClick: () =>
          latestSetParams.current((p) => {
            const s = parsePlannerState(p, todayDate)
            const now = effectivePlans(s.plans, groupIds)
            const shown = now === 'all' || now.includes(copiedPlan)
            const next = shown ? now : effectivePlans([...now, copiedPlan], groupIds)
            return plannerSearch({ view: 'week', date: targetFrom, plans: next })
          }),
      },
    })
  }

  const shown = entries.data ? filterEntries(entries.data, plans) : []
  const rows = slotRows(slots.data ?? [], plans, groupIds ?? [])
  const days = groupByDayAndSlot(shown, rows, range.from, range.to)
  const selected = localISODate(state.date)
  const selectedDay = days.find((d) => d.iso === selected)
  const failed = entries.error ?? slots.error
  const ready = entries.status === 'ready' && slots.status === 'ready' && !waitingForGroups
  const loading = !failed && !ready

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
            onManageSlots={() => setManaging(true)}
            shopping={view === 'week' ? { onOpen: openShopping, ready, buttonRef: shoppingRef } : undefined}
            offline={offline}
            menuRef={weekMenuRef}
          />
          <PlanSelect
            value={plans}
            groups={groups.data ?? []}
            onChange={(p) => go({ plans: effectivePlans(p, groupIds) })}
          />

          <section
            ref={periodRef}
            tabIndex={-1}
            aria-label={view === 'month' ? 'Monat' : 'Woche'}
            aria-busy={loading}
            className="outline-none"
          >
            {loading && (
              <PlannerSkeleton
                view={view}
                days={daysBetween(range.from, range.to) + 1}
                rows={rows.length || undefined}
              />
            )}
            {failed && (
              <ErrorState
                title="Plan konnte nicht geladen werden"
                description={userErrorText(failed)}
                onRetry={reload}
              />
            )}
            {/* The month keeps its grid when empty: it is the way to pick a day and to step through months. */}
            {ready && view === 'week' && shown.length === 0 && (
              <EmptyState
                icon={CalendarDays}
                title="Noch nichts geplant"
                action={
                  <Button size="sm" className="touch:h-10" onClick={() => openPlan(todayDate)}>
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
                          <TodayBadge hidden />
                        </>
                      )}
                    </h3>
                    <DayMeals
                      day={selectedDay}
                      groups={groups.data ?? []}
                      onAdd={(row) => openPlan(selectedDay.date, row)}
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
            slots={slots}
            groups={groups.data ?? []}
            onClose={() => setDialog(null)}
            onSaved={(entry, place) =>
              closeDialog(() => {
                // Planned or moved out of the shown period or plan: say so, or it looks like nothing happened.
                const { from, to } = toISORange(range)
                const shownHere = entry.date >= from && entry.date <= to && filterEntries([entry], plans).length > 0
                if (shownHere) return
                const day = parseISODate(entry.date)
                const verb = dialog.target.entry ? 'Verschoben' : 'Eingeplant'
                toast.success(`${verb}: ${day ? formatDayLabel(day) : entry.date}${place ? `, ${place}` : ''}`)
              })
            }
            onDeleted={() => closeDialog(() => toast.success('Eintrag gelöscht'))}
            onGone={() => closeDialog(() => toast.error(ENTRY_GONE))}
          />
        )}
        {shopping && (
          <Suspense fallback={null}>
            <PlanToListDialog
              range={shopping.range}
              plan={shopping.plan}
              groups={groups.data ?? []}
              // A send that ends after Back closed its dialog must not close a newer one.
              onClose={() => setShopping((now) => (now === shopping ? null : now))}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                shoppingRef.current?.focus()
              }}
            />
          </Suspense>
        )}
        {managing && (
          <SlotsDialog
            open
            slots={slots}
            groups={groups.data ?? []}
            plan={presetPlan(plans)}
            returnFocusTo={weekMenuRef}
            onEntriesChanged={reload}
            onClose={() => setManaging(false)}
          />
        )}
        {copying && (
          <CopyWeekDialog
            key={copying.key}
            open
            weekStart={copying.weekStart}
            entries={copying.entries}
            slots={copying.slots}
            groups={groups.data ?? []}
            plan={presetPlan(plans)}
            returnFocusTo={weekMenuRef}
            onClose={() => setCopying(null)}
            onCopied={onCopied}
          />
        )}
      </Page>
    </PlanRecipesProvider>
  )
}
