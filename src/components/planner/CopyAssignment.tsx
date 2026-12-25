// Where each entry of a copied week goes, before it is copied into a plan with other slots (#853). Per day the source
// stands left of its target day, on the phone above it. An entry moves by dragging, or by choosing it (tap, Enter) and
// then its target (tap, or arrow keys and Enter); Escape takes the choice back. It only edits the caller's places.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
} from '@dnd-kit/core'
import { Button, cn } from '@postxl/ui-components'
import type { MealPlanEntry, MealPlanEntryId, MealSlot } from '../../api/protocol'
import { useTags } from '../../catalog/CatalogProvider'
import { addDays, formatDayLabel } from '../../planner/dates'
import { groupByDayAndSlot } from '../../planner/grouping'
import { LOOSE_ROW, slotRows, type Place, type Places, type SlotRow } from '../../planner/slots'
import type { PlanTarget } from '../../planner/urlState'
import { MousePointerSensor } from '../dragSensors'
import { TriggerButton } from '../TriggerButton'
import { EntryName, entryText } from './EntryDot'
import { SlotLabel } from './SlotLabel'

// Long enough that a double tap on „Weiter“ doesn't press „Kopieren“ in the same place.
const READY_AFTER = 500
const HINT = 'Eintrag ziehen oder antippen, dann das Ziel antippen.'
// The live region below says it all; dnd-kit's own (English) one stays silent.
const SILENT = {
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
  screenReaderInstructions: { draggable: '' },
}

const zoneId = (iso: string, row: SlotRow) => `${iso}/${row.key}`
type Zone = { id: string; place: Place; label: string }
// An entry stands on both sides; `side` tells its two buttons apart.
type Side = 'source' | 'target'
const itemId = (side: Side, id: MealPlanEntryId) => `${side}-${id}`

export function CopyAssignment({
  entries,
  slots,
  plan,
  targetPlan,
  planName,
  weekStart,
  targetFrom,
  places,
  onPlace,
  disabled,
  escapeRef,
  onReady,
}: {
  /** The copied entries, in the server's order. */
  entries: MealPlanEntry[]
  slots: MealSlot[]
  plan: PlanTarget
  targetPlan: PlanTarget
  planName: (plan: PlanTarget) => string
  weekStart: Date
  targetFrom: Date
  places: Places
  onPlace: (id: MealPlanEntryId, place: Place) => void
  /** While the copy is on its way. */
  disabled: boolean
  /** Called on Escape: true if it took back a choice or a drag, so the dialog stays open. */
  escapeRef: MutableRefObject<(() => boolean) | null>
  /** The entries have been on screen for a moment. */
  onReady: () => void
}) {
  const tags = useTags().byId
  const [chosen, setChosen] = useState<{ id: MealPlanEntryId; side: Side } | null>(null)
  const [dragged, setDragged] = useState<MealPlanEntryId | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const nameOf = (id: MealPlanEntryId) => {
    const entry = entries.find((e) => e.id === id)
    return entry ? entryText(entry, tags) : ''
  }

  const sourceDays = groupByDayAndSlot(entries, slotRows(slots, [plan], []), weekStart, addDays(weekStart, 6))
  const targetRows = slotRows(slots, [targetPlan], [])
  // Copied in their order, so that is how they line up in a slot.
  const placed = entries.map((e, position) => ({ ...e, ...places.get(e.id), position }))
  const targetDays = groupByDayAndSlot(placed, targetRows, targetFrom, addDays(targetFrom, 6)).map((day) => ({
    ...day,
    rows: day.rows.some(({ row }) => row === LOOSE_ROW) ? day.rows : [...day.rows, { row: LOOSE_ROW, entries: [] }],
  }))
  const zones: Zone[][] = targetDays.map((day) =>
    day.rows.map(({ row }) => ({
      id: zoneId(day.iso, row),
      place: { date: day.iso, slotId: row.slots[0]?.id ?? null },
      label: `${formatDayLabel(day.date)}, ${row.name}`,
    })),
  )

  // Zone and entry buttons by id: a choice moves the focus to its zone, the drop back to the entry.
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const register = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) buttons.current.set(id, el)
    else buttons.current.delete(id)
  }
  const [focus, setFocus] = useState<{ id: string; scroll: boolean } | null>(null)
  useEffect(() => {
    if (focus) buttons.current.get(focus.id)?.focus({ preventScroll: !focus.scroll })
  }, [focus])

  const zoneOf = (id: MealPlanEntryId) => {
    const { date, slotId } = places.get(id) ?? {}
    return zones.flat().find((z) => z.place.date === date && z.place.slotId === slotId)
  }
  // `detail` 0: a click from the keyboard. After a tap the page must not jump to where the focus goes.
  const choose = (side: Side, id: MealPlanEntryId, { detail }: MouseEvent) => {
    if (chosen?.id === id) return cancel()
    setChosen({ id, side })
    setMessage(
      detail === 0
        ? `${nameOf(id)} ausgewählt. Pfeiltasten wählen das Ziel, Eingabe legt ab, Escape bricht ab.`
        : `${nameOf(id)} ausgewählt. Jetzt das Ziel antippen.`,
    )
    const zone = zoneOf(id)
    if (zone) setFocus({ id: zone.id, scroll: detail === 0 })
  }
  const cancel = () => {
    if (!chosen) return
    setChosen(null)
    setMessage('Auswahl aufgehoben.')
    setFocus({ id: itemId(chosen.side, chosen.id), scroll: false })
  }
  const drop = (id: MealPlanEntryId, zone: Zone) => {
    onPlace(id, zone.place)
    setMessage(`${nameOf(id)} liegt bei ${zone.label}.`)
  }
  const dropChosen = (zone: Zone, { detail }: MouseEvent) => {
    if (!chosen) return
    drop(chosen.id, zone)
    setChosen(null)
    setFocus({ id: itemId(chosen.side, chosen.id), scroll: detail === 0 })
  }
  const onZoneKeyDown = (e: KeyboardEvent, day: number, slot: number) => {
    const next = {
      ArrowUp: slot > 0 ? zones[day][slot - 1] : zones[day - 1]?.[zones[day - 1].length - 1],
      ArrowDown: zones[day][slot + 1] ?? zones[day + 1]?.[0],
      ArrowLeft: zones[day - 1]?.[slot],
      ArrowRight: zones[day + 1]?.[slot],
    }[e.key]
    if (!e.key.startsWith('Arrow')) return
    // At the edge, too: the arrow must not scroll the days away from under the choice.
    e.preventDefault()
    if (next) buttons.current.get(next.id)?.focus()
  }

  useEffect(() => {
    escapeRef.current = () => {
      if (dragged !== null) return true
      if (!chosen) return false
      cancel()
      return true
    }
    return () => {
      escapeRef.current = null
    }
  })

  const ready = useRef(onReady)
  useEffect(() => {
    const timer = setTimeout(() => ready.current(), READY_AFTER)
    return () => clearTimeout(timer)
  }, [])

  // Only a slot that shows under the pointer: those scrolled away behind the bar, the footer or the dialog's edge keep
  // their place on the screen for dnd-kit, and letting go there would drop into them unseen.
  const barRef = useRef<HTMLDivElement>(null)
  const collisionDetection: CollisionDetection = (args) => {
    const { x, y } = args.pointerCoordinates ?? {}
    if (x === undefined || y === undefined) return []
    const shown = document.elementsFromPoint(x, y)
    if (barRef.current && shown.includes(barRef.current)) return []
    return pointerWithin(args).filter(({ id }) => {
      const node = args.droppableContainers.find((c) => c.id === id)?.node.current
      return node != null && shown.includes(node)
    })
  }

  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )
  const item = (side: Side, entry: MealPlanEntry, where: string) => (
    <EntryButton
      key={entry.id}
      id={itemId(side, entry.id)}
      entry={entry}
      label={`${entryText(entry, tags)}, ${where}`}
      chosen={chosen?.id === entry.id}
      dragged={dragged === entry.id}
      disabled={disabled}
      buttonRef={register(itemId(side, entry.id))}
      onClick={(e) => choose(side, entry.id, e)}
    />
  )
  const draggedEntry = entries.find((e) => e.id === dragged)

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      accessibility={SILENT}
      onDragStart={({ active }) => {
        setChosen(null)
        setMessage(null)
        setDragged(active.data.current?.entryId as MealPlanEntryId)
      }}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ over }) => {
        const zone = zones.flat().find((z) => z.id === over?.id)
        if (dragged !== null && zone) drop(dragged, zone)
        setDragged(null)
      }}
    >
      <div
        ref={barRef}
        className="sticky top-0 z-20 flex min-h-12 items-center justify-between gap-2 bg-background py-1 text-sm"
      >
        <p role="status">{message ?? HINT}</p>
        {chosen && (
          <Button
            variant="outline"
            size="sm"
            aria-label="Auswahl aufheben"
            className="shrink-0 touch:h-10"
            onClick={cancel}
          >
            Aufheben
          </Button>
        )}
      </div>
      <ol className="flex flex-col gap-4">
        {targetDays.map((day, d) => {
          const source = sourceDays[d]
          const used = source.rows.filter((r) => r.entries.length > 0)
          return (
            <li key={day.iso} className="grid grid-cols-2 gap-x-4 gap-y-2 phone:grid-cols-1">
              <section aria-label={`Von ${planName(plan)}, ${formatDayLabel(source.date)}`} className="min-w-0">
                <DayHead plan={planName(plan)} date={source.date} />
                {used.length === 0 && <p className="px-1.5 py-1.5 text-sm text-muted-foreground">Nichts geplant</p>}
                {used.map(({ row, entries: list }) => (
                  <div key={row.key} className={ROW}>
                    <RowName row={row} />
                    <div className={ITEMS}>
                      {list.map((e) => item('source', e, `${formatDayLabel(source.date)}, ${row.name}`))}
                    </div>
                  </div>
                ))}
              </section>
              <section
                aria-label={`Nach ${planName(targetPlan)}, ${formatDayLabel(day.date)}`}
                className="min-w-0 rounded-lg bg-muted/60 p-1"
              >
                <DayHead plan={planName(targetPlan)} date={day.date} />
                {day.rows.map(({ row, entries: list }, s) => {
                  const zone = zones[d][s]
                  return (
                    <DropZone key={zone.id} id={zone.id} label={zone.label}>
                      <RowName row={row} />
                      <div className={ITEMS}>{list.map((e) => item('target', e, zone.label))}</div>
                      {chosen && !disabled && (
                        <TriggerButton
                          ref={register(zone.id)}
                          variant="bare"
                          aria-label={`Hier ablegen: ${zone.label}`}
                          // One stop for Tab; the arrow keys go through the rest.
                          tabIndex={zone.id === zoneOf(chosen.id)?.id ? 0 : -1}
                          onClick={(e) => dropChosen(zone, e)}
                          onKeyDown={(e) => onZoneKeyDown(e, d, s)}
                          className="absolute inset-0 z-10 cursor-pointer rounded-md border border-dashed border-border-strong hover:bg-foreground/5 focus-visible:ring-ring/50"
                        />
                      )}
                    </DropZone>
                  )
                })}
              </section>
            </li>
          )
        })}
      </ol>
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {draggedEntry && (
            <span className={cn(ITEM, 'w-fit cursor-grabbing shadow-lg')}>
              <EntryName entry={draggedEntry} />
            </span>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  )
}

const ROW = 'relative flex min-h-9 items-center gap-2 rounded-md px-1.5 py-0.5 touch:min-h-11'
const ITEMS = 'flex min-w-0 flex-1 flex-wrap gap-1'
const ITEM = 'flex h-8 max-w-full min-w-0 items-center rounded-md border bg-card px-2 text-sm touch:h-10'

function DayHead({ plan, date }: { plan: string; date: Date }) {
  return (
    <p className="flex min-w-0 gap-1.5 px-1.5 py-1 text-sm">
      <span className="shrink-0 font-semibold tabular-nums">{formatDayLabel(date)}</span>
      <span className="truncate text-muted-foreground">{plan}</span>
    </p>
  )
}

const RowName = ({ row }: { row: SlotRow }) => (
  <SlotLabel name={row.name} look={row.look} className="w-28 shrink-0 text-xs phone:w-24 text-muted-foreground" />
)

function DropZone({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={label}
      className={cn(ROW, isOver && 'outline-2 -outline-offset-1 outline-foreground/70 outline-dashed')}
    >
      {children}
    </div>
  )
}

function EntryButton({
  id,
  entry,
  label,
  chosen,
  dragged,
  disabled,
  buttonRef,
  onClick,
}: {
  id: string
  entry: MealPlanEntry
  label: string
  chosen: boolean
  dragged: boolean
  disabled: boolean
  buttonRef: (el: HTMLButtonElement | null) => void
  onClick: (e: MouseEvent) => void
}) {
  const { setNodeRef, listeners } = useDraggable({ id, data: { entryId: entry.id }, disabled })
  return (
    <TriggerButton
      ref={(el) => {
        setNodeRef(el)
        buttonRef(el)
      }}
      variant="bare"
      aria-label={label}
      aria-pressed={chosen}
      aria-disabled={disabled || undefined}
      {...listeners}
      onClick={disabled ? undefined : onClick}
      className={cn(
        ITEM,
        'cursor-grab touch-manipulation select-none hover:bg-hover focus-visible:ring-ring/50 [-webkit-touch-callout:none]',
        chosen && 'border-foreground bg-foreground text-background hover:bg-foreground',
        dragged && 'opacity-40',
      )}
    >
      <EntryName entry={entry} />
    </TriggerButton>
  )
}
