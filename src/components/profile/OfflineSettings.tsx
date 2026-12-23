// The profile's „Offline“ section (Phase 8): the per-device settings, the space Foodly's offline store takes (recipes
// images and shopping lists apart, #640, #827), „Jetzt synchronisieren“, „Cache leeren“, „Nur Bilder löschen“ and
// „Nur Einkaufslisten löschen“. The storage limit
// applies on the next cache write or sync. With offline mode off only the switch shows, plus the usage row while the
// store still holds data, so it can still be emptied.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Spinner,
  cn,
} from '@postxl/ui-components'
import {
  clampLimit,
  isOfflineStoreAvailable,
  LIMIT_MAX_MB,
  LIMIT_MIN_MB,
  LIMIT_STEP_MB,
  MAX_RECIPES_STEPS,
  OfflineDbBlockedError,
} from '../../api/offline'
import type { OfflineUsage, SaveMode, Transfer } from '../../api/offline'
import { foodly } from '../../api'
import { pendingLabel, useOfflineQueue, useQueuedTicks } from '../../hooks/useOffline'
import { useOfflineSettings } from '../../hooks/useOfflineSettings'
import { errorMessage } from '../../lib/errorMessage'
import { ROW_DIVIDER } from '../rowDivider'
import { TouchSwitch } from '../TouchSwitch'
import { Segment } from '../list/Segment'
import { OfflineConflicts } from './OfflineConflicts'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const ROW = cn('flex items-center gap-3.5 rounded-md p-3', ROW_DIVIDER)
const SEGMENT_ROW = cn(ROW, 'flex-wrap gap-y-2')
const LABEL = 'min-w-0 flex-1 font-medium'
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'
const SEGMENT_ITEM = 'h-8 touch:h-10'
// Limit knob ≥ 40 × 40 on touch (design.md §7): the postxl Slider takes no classes for its 16 px thumb, so a descendant
// variant puts ::after on it. No `relative` on the thumb: Radix' wrapper is already positioned, and the border would
// shrink the box to 38. py-3 keeps the area off the number field and inside this row (the positioned next row paints over it).
const SLIDER_THUMB_TOUCH = 'touch:py-3 [&_[role=slider]]:touch:after:absolute [&_[role=slider]]:touch:after:-inset-3'
const INVALID_FLASH_MS = 600
// Fade and slide in on mount (@starting-style), only without reduced motion.
const REVEAL =
  'motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:starting:-translate-y-1 motion-safe:starting:opacity-0'

const TRANSFER_OPTIONS: { value: Transfer; label: string }[] = [
  { value: 'wifi', label: 'Nur WLAN' },
  { value: 'mobile', label: 'Auch mobil' },
]
const SAVE_OPTIONS: { value: SaveMode; label: string }[] = [
  { value: 'off', label: 'Aus' },
  { value: 'wifi', label: 'Nur WLAN' },
  { value: 'always', label: 'Immer' },
]

// Select values are strings; 'all' stands for null („Alle“).
const ALL = 'all'
const countLabel = (n: number | null) => (n === null ? 'Alle' : String(n))

function keptHint(n: number | null): string {
  return n === null
    ? 'Foodly hält alle Rezepte offline bereit, die du sehen kannst, zuletzt geöffnete zuerst, dann deine neuesten. Das Speicher-Limit gilt weiter.'
    : `Foodly hält bis zu ${n} Rezepte offline bereit, zuletzt geöffnete zuerst, dann deine neuesten. Angeheftete kommen dazu.`
}

const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })

export function formatMb(mb: number): string {
  return mb < 1000 ? `${decimal.format(mb)} MB` : `${decimal.format(mb / 1000)} GB`
}

const LIMIT_RANGE = `${formatMb(LIMIT_MIN_MB)} bis ${formatMb(LIMIT_MAX_MB)}`

// Below 0.05 MB a part isn't empty, it just rounds to 0.
function formatBytes(bytes: number): string {
  if (bytes > 0 && bytes < 50_000) return '< 0,1 MB'
  return formatMb(bytes / 1_000_000)
}

function usageState(usage: Usage): string {
  if (usage === 'unavailable') return 'nicht verfügbar'
  if (usage === 'blocked') return 'In einem anderen Tab ist Foodly noch offen'
  return '…'
}

// null while loading, 'unavailable' without IndexedDB (e.g. some private modes) or when it fails, 'blocked' while
// another tab holds the old version. No automatic retry: closing that tab is up to the user, reopening the page reads
// again.
type Usage = OfflineUsage | null | 'unavailable' | 'blocked'

function useOfflineUsage() {
  const [usage, setUsage] = useState<Usage>(isOfflineStoreAvailable() ? null : 'unavailable')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!isOfflineStoreAvailable()) return
    let live = true
    foodly.offline.storage().then(
      (parts) => live && setUsage(parts),
      (error: unknown) => live && setUsage(error instanceof OfflineDbBlockedError ? 'blocked' : 'unavailable'),
    )
    return () => {
      live = false
    }
  }, [version])
  return [usage, () => setVersion((v) => v + 1)] as const
}

// Side by side where there is room, as two lines on a phone.
function UsageValue({ usage }: { usage: Usage }) {
  const parts = typeof usage === 'object' && usage !== null ? usage : null
  return (
    <span
      className="flex flex-col items-end text-muted-foreground tabular-nums sm:flex-row sm:flex-wrap sm:justify-end sm:gap-x-1.5"
      data-testid="offline-usage"
      aria-live="polite"
    >
      {parts ? (
        <>
          <span data-testid="offline-usage-recipes">{`Rezepte ${formatBytes(parts.recipes)}`}</span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <span data-testid="offline-usage-images">{`Bilder ${formatBytes(parts.images)}`}</span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <span data-testid="offline-usage-shopping">{`Einkaufslisten ${formatBytes(parts.shopping)}`}</span>
        </>
      ) : (
        usageState(usage)
      )}
    </span>
  )
}

const focusStorage = () =>
  (document.getElementById('offline-clear-cache') ?? document.getElementById('offline-mode-switch'))?.focus()

export function OfflineSettings() {
  const [settings, update] = useOfflineSettings()
  // The slider shows its value while dragging; it is saved once, on release.
  const [limitDraft, setLimitDraft] = useState(settings.limitMb)
  const [usage, refreshUsage] = useOfflineUsage()
  const sliderBoxRef = useRef<HTMLDivElement>(null)
  // The postxl Slider forwards no aria props to its thumb (see DurationFilter), so name and value text go onto the
  // DOM node directly, before paint.
  useLayoutEffect(() => {
    const thumb = sliderBoxRef.current?.querySelector('[role=slider]')
    thumb?.setAttribute('aria-labelledby', 'offline-limit')
    thumb?.setAttribute('aria-valuetext', formatMb(limitDraft))
  }, [limitDraft, settings.enabled])
  const [confirm, setConfirm] = useState<'all' | 'images' | 'lists' | null>(null)
  const off = !settings.enabled
  const parts = typeof usage === 'object' && usage !== null ? usage : null
  // Off: only while there is something to empty. 'blocked' can't tell, and says why the store can't be read.
  const showStorage =
    !off || usage === 'blocked' || (parts !== null && parts.recipes + parts.images + parts.shopping > 0)
  const hasImages = parts !== null && parts.images > 0
  const hasLists = parts !== null && parts.shopping > 0
  // Without their lists the waiting ticks would be out of sight (#827).
  const ticks = useQueuedTicks().size
  // Switching off with changes still waiting would strand them: writes would go live, and the old queue would
  // replace those edits once offline mode came back on.
  const { pending } = useOfflineQueue()
  const lockedOn = settings.enabled && pending > 0

  return (
    <section aria-labelledby="profile-offline">
      <h2 id="profile-offline" className={SECTION_HEADING}>
        Offline
      </h2>
      <Card className={CARD}>
        <div className={ROW}>
          {/* A real label: tapping the text toggles too (a disabled switch ignores it). leading-[inherit] undoes
              Label's leading-none, which would cramp the text when it wraps. */}
          <Label id="offline-mode" htmlFor="offline-mode-switch" className={cn(LABEL, 'leading-[inherit]')}>
            Offline-Modus
          </Label>
          <TouchSwitch
            id="offline-mode-switch"
            aria-labelledby="offline-mode"
            aria-describedby={lockedOn ? 'offline-mode-locked' : off ? 'offline-mode-hint' : undefined}
            checked={settings.enabled}
            disabled={lockedOn}
            onCheckedChange={(enabled) => {
              update({ enabled })
              // A background sync may have filled the store since the last read; the row must not hide leftover data.
              if (!enabled) refreshUsage()
            }}
          />
        </div>
        {lockedOn && (
          <p id="offline-mode-locked" className="px-3 pb-3 text-sm text-muted-foreground">
            {`Ausschalten erst nach dem Hochladen möglich (${pendingLabel(pending)}).`}
          </p>
        )}
        {off && (
          <p id="offline-mode-hint" className="px-3 pb-3 text-sm text-muted-foreground">
            Rezepte und Einkaufslisten auf diesem Gerät speichern, damit du sie ohne Netz nutzen kannst.
          </p>
        )}
        {!off && (
          <div className={REVEAL}>
            <div className={SEGMENT_ROW}>
              <span id="offline-download" className={LABEL}>
                Laden
              </span>
              <Segment<Transfer>
                value={settings.download}
                onChange={(download) => update({ download })}
                options={TRANSFER_OPTIONS}
                withLabels
                itemClassName={SEGMENT_ITEM}
                aria-labelledby="offline-download"
              />
            </div>
            <div className={SEGMENT_ROW}>
              <span id="offline-upload" className={LABEL}>
                Hochladen
              </span>
              <Segment<Transfer>
                value={settings.upload}
                onChange={(upload) => update({ upload })}
                options={TRANSFER_OPTIONS}
                withLabels
                itemClassName={SEGMENT_ITEM}
                aria-labelledby="offline-upload"
              />
            </div>
            <div className={SEGMENT_ROW}>
              <span id="offline-images" className={LABEL}>
                Bilder speichern
              </span>
              <Segment<SaveMode>
                value={settings.images}
                onChange={(images) => update({ images })}
                options={SAVE_OPTIONS}
                withLabels
                itemClassName={SEGMENT_ITEM}
                aria-labelledby="offline-images"
              />
            </div>
            <div className={SEGMENT_ROW}>
              <span id="offline-shopping" className={LABEL}>
                Einkaufslisten speichern
              </span>
              <Segment<SaveMode>
                value={settings.shoppingLists}
                onChange={(shoppingLists) => update({ shoppingLists })}
                options={SAVE_OPTIONS.map((o) =>
                  o.value === 'off' && ticks > 0 ? { ...o, disabled: true, describedBy: 'offline-lists-locked' } : o,
                )}
                withLabels
                itemClassName={SEGMENT_ITEM}
                aria-labelledby="offline-shopping"
              />
              {ticks > 0 && (
                <p id="offline-lists-locked" className="basis-full text-sm text-muted-foreground">
                  {`„Aus“ und Löschen erst nach dem Hochladen möglich (${ticks === 1 ? '1 Haken wartet' : `${ticks} Haken warten`}).`}
                </p>
              )}
            </div>
            <div className={SEGMENT_ROW}>
              <span id="offline-max-recipes" className={LABEL}>
                Rezepte offline behalten
              </span>
              <Select
                value={settings.maxRecipes === null ? ALL : String(settings.maxRecipes)}
                onValueChange={(v) => update({ maxRecipes: v === ALL ? null : Number(v) })}
              >
                <SelectTrigger
                  size="sm"
                  className="w-24 touch:h-10"
                  aria-labelledby="offline-max-recipes"
                  aria-describedby="offline-max-recipes-hint"
                >
                  <SelectValue>{countLabel(settings.maxRecipes)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {[...MAX_RECIPES_STEPS, null].map((n) => (
                    <SelectItem key={countLabel(n)} value={n === null ? ALL : String(n)}>
                      {countLabel(n)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id="offline-max-recipes-hint" className="basis-full text-sm text-muted-foreground">
                {keptHint(settings.maxRecipes)}
              </p>
            </div>
            <LimitField
              value={limitDraft}
              onCommit={(mb) => {
                setLimitDraft(mb)
                if (mb !== settings.limitMb) update({ limitMb: mb })
              }}
            >
              {/* px: room for the knob's hover ring at both ends (as in the duration filter). */}
              <div ref={sliderBoxRef} className={cn('px-2', SLIDER_THUMB_TOUCH)}>
                <Slider
                  aria-labelledby="offline-limit"
                  sliderVariant="gray"
                  min={LIMIT_MIN_MB}
                  max={LIMIT_MAX_MB}
                  step={LIMIT_STEP_MB}
                  value={[limitDraft]}
                  onValueChange={([v]) => setLimitDraft(v)}
                  onValueCommit={([v]) => update({ limitMb: v })}
                />
              </div>
            </LimitField>
            <SyncRow disabled={!isOfflineStoreAvailable()} onSynced={refreshUsage} />
          </div>
        )}
        {showStorage && (
          <div className={cn(ROW, 'flex-wrap gap-y-2', REVEAL)}>
            {/* flex-auto, not flex-1: with its text as basis the buttons wrap below instead of squeezing the label. */}
            <span className={cn(LABEL, 'flex-auto')}>Belegter Speicher</span>
            <UsageValue usage={usage} />
            <span className="ml-auto flex flex-wrap justify-end gap-2">
              {hasImages && (
                <Button variant="outline" size="sm" className="touch:h-10" onClick={() => setConfirm('images')}>
                  Nur Bilder löschen
                </Button>
              )}
              {hasLists && (
                <Button
                  variant="outline"
                  size="sm"
                  className="touch:h-10"
                  disabled={ticks > 0}
                  aria-describedby={ticks > 0 && !off ? 'offline-lists-locked' : undefined}
                  onClick={() => setConfirm('lists')}
                >
                  Nur Einkaufslisten löschen
                </Button>
              )}
              <Button
                id="offline-clear-cache"
                variant="outline"
                size="sm"
                className="touch:h-10"
                disabled={!isOfflineStoreAvailable()}
                onClick={() => setConfirm('all')}
              >
                Cache leeren
              </Button>
            </span>
          </div>
        )}
      </Card>
      <OfflineConflicts />
      <ClearDialog
        open={confirm === 'all'}
        onOpenChange={(open) => setConfirm(open ? 'all' : null)}
        title="Cache leeren?"
        description="Alle offline gespeicherten Rezepte, Bilder und Einkaufslisten werden von diesem Gerät gelöscht. Die Einstellungen bleiben."
        warnPending
        confirmLabel="Leeren"
        failure="Leeren fehlgeschlagen"
        clear={foodly.offline.clear}
        onCleared={refreshUsage}
        // Off, the emptied store takes the row and its button with it, so focus goes to the switch instead.
        focusAfterClear={off ? () => document.getElementById('offline-mode-switch')?.focus() : undefined}
      />
      <ClearDialog
        open={confirm === 'images'}
        onOpenChange={(open) => setConfirm(open ? 'images' : null)}
        title="Bilder löschen und künftig keine Bilder mehr speichern?"
        description="Die offline gespeicherten Bilder werden von diesem Gerät gelöscht, „Bilder speichern“ steht danach auf „Aus“. Rezepte und nicht hochgeladene Änderungen bleiben. Offline zeigen Rezepte dann einen Platzhalter, online laden die Bilder wie gewohnt."
        confirmLabel="Bilder löschen"
        failure="Löschen fehlgeschlagen"
        clear={foodly.offline.clearImages}
        onCleared={refreshUsage}
        // The button goes with the images; „Cache leeren“ beside it stays, unless offline mode is off and nothing is left.
        focusAfterClear={focusStorage}
      />
      <ClearDialog
        open={confirm === 'lists'}
        onOpenChange={(open) => setConfirm(open ? 'lists' : null)}
        title="Gespeicherte Einkaufslisten löschen?"
        description="Die Einkaufslisten werden nur von diesem Gerät gelöscht, auf dem Server bleiben sie unverändert. Beim nächsten Öffnen speichert Foodly eine Liste wieder, solange „Einkaufslisten speichern“ an ist."
        confirmLabel="Einkaufslisten löschen"
        failure="Löschen fehlgeschlagen"
        clear={foodly.offline.clearLists}
        onCleared={refreshUsage}
        focusAfterClear={focusStorage}
      />
    </section>
  )
}

// The limit block: label, the one field that shows and takes the limit in MB (#745), then the slider (children) and the hint for
// an out-of-range value. Invalid input is never saved: the field flashes, then shows the last valid value again; the
// hint stays until the next edit, a slider move or switching offline mode off (which unmounts it), so it can be read and announced.
function LimitField({
  value,
  onCommit,
  children,
}: {
  value: number
  onCommit: (mb: number) => void
  children: ReactNode
}) {
  // null while not editing, so the field follows the slider.
  const [text, setText] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [hint, setHint] = useState(false)
  // A slider move drops the hint for good (checked during render, not in an effect).
  const [shownFor, setShownFor] = useState(value)
  if (shownFor !== value) {
    setShownFor(value)
    setHint(false)
  }
  const inputRef = useRef<HTMLInputElement>(null)
  const flashTimer = useRef<number | null>(null)
  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    }
  }, [])

  const reset = () => {
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    flashTimer.current = null
    setInvalid(false)
    setHint(false)
  }

  const commit = () => {
    if (text === null || invalid) return
    const mb = Number(text)
    // The range is checked before rounding, so 150 is refused rather than rounded up to 200.
    if (text === '' || mb < LIMIT_MIN_MB || mb > LIMIT_MAX_MB) {
      setInvalid(true)
      setHint(true)
      flashTimer.current = window.setTimeout(() => {
        flashTimer.current = null
        setInvalid(false)
        // Still in the field: select the restored value so the next try replaces it instead of appending.
        if (document.activeElement === inputRef.current) {
          flushSync(() => setText(String(value)))
          inputRef.current?.select()
        } else setText(null)
      }, INVALID_FLASH_MS)
      return
    }
    setText(null)
    onCommit(clampLimit(mb))
  }

  return (
    <div className={cn(ROW, 'flex-col items-stretch gap-2')}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <span id="offline-limit" className={LABEL}>
          Speicher-Limit
        </span>
        <span className="flex items-center gap-1.5">
          <Input
            ref={inputRef}
            value={text ?? String(value)}
            onFocus={(e) => {
              reset()
              setText(String(value))
              e.currentTarget.select()
            }}
            onChange={(e) => {
              reset()
              setText(e.target.value.replace(/\D/g, ''))
            }}
            // A slider click while something is typed: going by the Radix source, it focuses the thumb (this blur
            // saves the typed value) before it reports the clicked value, so the click should win.
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              else if (e.key === 'Escape') {
                reset()
                setText(null)
              }
            }}
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            aria-label="Speicher-Limit in MB"
            aria-invalid={invalid || undefined}
            aria-describedby={hint ? 'offline-limit-error' : undefined}
            className="h-8 min-h-8 w-16 px-2 text-right tabular-nums touch:h-10"
          />
          <span aria-hidden className="text-muted-foreground">
            MB
          </span>
        </span>
      </div>
      {children}
      {/* Always mounted so the live region announces; empty:-mt-2 takes back the gap while there is no hint. */}
      <p id="offline-limit-error" aria-live="polite" className="text-sm text-destructive empty:-mt-2">
        {hint && LIMIT_RANGE}
      </p>
    </div>
  )
}

const syncedFormat = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' })

// „Jetzt synchronisieren“: the same sync as at start and reconnect; it skips itself in the background or on a
// connection the „Laden“ setting excludes, which the row then says. The help text follows OfflineSync.tsx (triggers;
// the Wi-Fi switch is native only) and sync.ts (upload before download, each gated by its setting).
function SyncRow({ disabled, onSynced }: { disabled: boolean; onSynced: () => void }) {
  const queue = useOfflineQueue()
  const [syncedAt, setSyncedAt] = useState<number | undefined>(undefined)
  const [state, setState] = useState<'idle' | 'running' | 'skipped' | 'failed'>('idle')
  useEffect(() => {
    let live = true
    void foodly.offline
      .syncedAt()
      .then((at) => live && setSyncedAt(at))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const onSync = async () => {
    setState('running')
    try {
      const result = await foodly.offline.sync()
      setState(result === 'done' ? 'idle' : 'skipped')
      setSyncedAt(await foodly.offline.syncedAt())
      onSynced()
    } catch {
      setState('failed')
    }
  }

  const note =
    state === 'skipped'
      ? 'Nicht möglich: offline oder Verbindung laut „Laden“ nicht erlaubt'
      : state === 'failed'
        ? 'Synchronisieren fehlgeschlagen'
        : syncedAt
          ? `Zuletzt: ${syncedFormat.format(syncedAt)}`
          : 'Noch nie synchronisiert'

  return (
    <div className={cn(ROW, 'flex-wrap gap-y-2')}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Daten laden</span>
        <span className="block text-sm text-muted-foreground" data-testid="offline-synced">
          {note}
        </span>
        {queue.failed ? (
          <span className="block text-sm text-destructive" data-testid="offline-queue">
            {`Hochladen fehlgeschlagen: ${queue.failed} (${pendingLabel(queue.pending)})`}
          </span>
        ) : (
          queue.pending > 0 && (
            <span className="block text-sm text-muted-foreground" data-testid="offline-queue">
              {pendingLabel(queue.pending)}
            </span>
          )
        )}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="touch:h-10"
        disabled={disabled || state === 'running'}
        aria-describedby="offline-sync-help"
        onClick={() => void onSync()}
      >
        {state === 'running' && <Spinner className="size-4" />}
        Jetzt synchronisieren
      </Button>
      <p id="offline-sync-help" className="basis-full text-sm text-muted-foreground">
        Foodly gleicht automatisch ab: beim Start, wenn die Verbindung zurückkommt und in der App beim Wechsel ins WLAN.
        Zuerst werden deine Änderungen hochgeladen, dann die gespeicherten Rezepte aktualisiert. „Jetzt synchronisieren“
        macht beides sofort. „Laden“ und „Hochladen“ legen fest, ob das auch über mobile Daten passiert. Haken auf
        Einkaufslisten werden immer sofort hochgeladen.
      </p>
    </div>
  )
}

// „Cache leeren“ and „Nur Bilder löschen“. `warnPending`: the clear also drops the changes still waiting for upload.
function ClearDialog({
  open,
  onOpenChange,
  title,
  description,
  warnPending = false,
  confirmLabel,
  failure,
  clear,
  onCleared,
  focusAfterClear,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  warnPending?: boolean
  confirmLabel: string
  failure: string
  clear: () => Promise<void>
  onCleared: () => void
  focusAfterClear?: () => void
}) {
  const [pending, setPending] = useState(false)
  const cleared = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const waiting = useOfflineQueue().pending

  const onConfirm = async () => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await clear()
      cleared.current = true
      onCleared()
      onOpenChange(false)
    } catch (e) {
      setError(errorMessage(e, failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (!next) setError(null)
        onOpenChange(next)
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          if (cleared.current && focusAfterClear) {
            e.preventDefault()
            focusAfterClear()
          }
          cleared.current = false
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {description}
            {warnPending &&
              waiting > 0 &&
              ` ${waiting === 1 ? '1 Änderung wurde' : `${waiting} Änderungen wurden`} noch nicht hochgeladen und ${waiting === 1 ? 'geht' : 'gehen'} verloren.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} className="touch:h-10">
            Abbrechen
          </AlertDialogCancel>
          {/* As in DeleteRecipeDialog: a plain Button keeps the dialog open for an error, aria-disabled keeps
              focus. */}
          <Button
            variant="destructive"
            onClick={() => void onConfirm()}
            aria-disabled={pending}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50 touch:h-10"
          >
            {pending && <Spinner className="size-4" />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
