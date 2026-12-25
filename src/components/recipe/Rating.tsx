import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage, Button, Separator, Slider, cn } from '@postxl/ui-components'
import { RatingMeta, StarMeter, Stars } from './Stars'
import { ResponsivePanel, type PanelVariant } from '../ResponsivePanel'
import { TriggerButton } from '../TriggerButton'
import { foodly } from '../../api'
import { errorMessage } from '../../lib/errorMessage'
import { tick } from '../../lib/haptics'
import {
  visibleRating,
  formatAverageRating,
  formatRating,
  ratingsByRole,
  collaborationState,
  type RatedRole,
} from '../../api/views'
import { useCurrentUserId, useUser } from '../../catalog/CatalogProvider'
import { userImageSrc } from '../../api/assets'
import type { Recipe, UserId } from '../../api/protocol'

const ROLE_LABEL: Record<RatedRole, string> = {
  owner: 'Besitzer',
  editor: 'Bearbeiter',
  viewer: 'Betrachter',
  other: 'Weitere',
}

const ROLE_ORDER: RatedRole[] = ['owner', 'editor', 'viewer', 'other']

// Full 5-star bar + number for the Durchschnitt row; tabular N,N keeps the
// width stable.
function StarsValue({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-2 tabular-nums">
      <Stars value={value} size="xs" />
      {formatAverageRating(value)}
    </span>
  )
}

function StarValue({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <Star className="h-3.5 w-3.5 fill-current text-star" />
      {formatRating(value)}
    </span>
  )
}

function RaterRow({ id, rating, isCurrent }: { id: UserId; rating: number; isCurrent: boolean }) {
  const user = useUser(id)
  const name = user?.name ?? `User ${id}`
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <Avatar className="h-6 w-6 shrink-0">
          {user?.profilePicture && <AvatarImage src={userImageSrc(user.profilePicture)} alt="" />}
          <AvatarFallback className="text-xs">{initial}</AvatarFallback>
        </Avatar>
        <span className="truncate">
          {name}
          {isCurrent && <span className="text-muted-foreground"> (Du)</span>}
        </span>
      </span>
      <span className="shrink-0 text-muted-foreground">
        <StarValue value={rating} />
      </span>
    </li>
  )
}

const STEP = 0.25
// Radix has no empty value. Below `min` it draws nothing sensible (thumb and range are hidden), and every tap, drag
// or key lands on ≥ 1, which Radix sees as a change and commits: the first input sets the rating.
const UNRATED = 1 - STEP

// Editable own rating, shown in every collaboration mode: a slider in quarter stars (#535). It shows its value while
// dragging and saves on release (each key commits too). Saves run one after another so fast key steps arrive in
// order, and the slider stays enabled meanwhile: a disabled Radix thumb would drop the keyboard focus.
function MyRatingInput({
  recipe,
  layout,
  onChange,
}: {
  recipe: Recipe
  layout: PanelVariant
  onChange?: (recipe: Recipe) => void
}) {
  const currentUserId = useCurrentUserId()
  const own = currentUserId === null ? null : (recipe.rating.find((r) => r.user === currentUserId)?.rating ?? null)
  // The value being dragged or saved; undefined shows the recipe's own rating again.
  const [draft, setDraft] = useState<number | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const queue = useRef(Promise.resolve())
  // Bumped by every drag step and save, so a finished save only hands back to the recipe's value when nothing
  // newer happened (comparing values would misfire on 4 → 4,25 → 4 → 4,25).
  const edit = useRef(0)
  const pending = useRef(0)
  const lastSave = useRef({ edition: 0, value: null as number | null })
  const sliderBoxRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const shown = draft === undefined ? own : draft
  const disabled = currentUserId === null

  // The postxl Slider forwards no aria props to its thumb (see DurationFilter), so name and value text go onto the
  // DOM node directly, before paint.
  useLayoutEffect(() => {
    const thumb = sliderBoxRef.current?.querySelector('[role=slider]')
    thumb?.setAttribute('aria-labelledby', labelId)
    thumb?.setAttribute('aria-valuetext', shown === null ? 'Nicht bewertet' : `${formatRating(shown)} von 5 Sternen`)
  }, [labelId, shown])

  // A save that fails after the panel closed shows no message; the trigger then just keeps the old value.
  const save = (value: number | null, write: () => Promise<Recipe>) => {
    const edition = ++edit.current
    lastSave.current = { edition, value }
    pending.current++
    setDraft(value)
    queue.current = queue.current.then(async () => {
      setError(null)
      try {
        onChange?.(await write())
      } catch (e) {
        setError(errorMessage(e, 'Bewertung konnte nicht gespeichert werden'))
      } finally {
        pending.current--
        // Back to the recipe's value (after a failure: the old one), unless a newer drag or save has moved on.
        if (edition === edit.current) setDraft(undefined)
      }
    })
  }

  const dropIdleDraft = () => {
    if (pending.current === 0) setDraft(undefined)
  }

  const sheet = layout === 'sheet'
  const unrated = shown === null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 font-medium">
        <span id={labelId}>Deine Bewertung</span>
        {/* The thumb carries the value for screen readers. */}
        <span aria-hidden className="inline-flex items-center gap-2 tabular-nums">
          <Stars value={shown ?? 0} size={sheet ? 'md' : 'sm'} />
          <span className={cn('min-w-[4ch] text-right', unrated && 'font-normal text-muted-foreground')}>
            {unrated ? 'Bewerten' : formatRating(shown)}
          </span>
        </span>
      </div>
      {/* px: room for the knob at both ends. Unrated: no thumb and no range; the keyboard focus rings the box. */}
      <div
        ref={sliderBoxRef}
        data-vaul-no-drag
        // A drag back to where it started commits nothing; without a save in flight, follow the recipe again.
        // Runs after Radix' own pointer-up, so a real commit has already counted as pending.
        onPointerUp={dropIdleDraft}
        onPointerCancel={dropIdleDraft}
        className={cn(
          'rounded-md px-2 [&_[data-slot=slider-range]]:bg-star',
          // ≥ 40 × 40 on touch (design.md §7): the postxl thumb takes no classes, so ::after grows its hit area.
          '[&_[role=slider]]:touch:after:absolute [&_[role=slider]]:touch:after:-inset-3',
          // The gray knob has no focus ring of its own, and the unrated one is invisible: the box shows the focus.
          'has-[[role=slider]:focus-visible]:ring-[3px] has-[[role=slider]:focus-visible]:ring-ring/50',
          unrated && '[&_[data-slot=slider-range]]:hidden [&_[role=slider]]:opacity-0',
        )}
      >
        <Slider
          className="h-10"
          sliderVariant="gray"
          knobVariant="gray"
          min={1}
          max={5}
          step={STEP}
          disabled={disabled}
          value={[shown ?? UNRATED]}
          onValueChange={([v]) => {
            if (v !== shown) tick()
            // For keys Radix commits first and reports the change right after: that echo is not a newer edit.
            const echo = lastSave.current.edition === edit.current && lastSave.current.value === v
            if (!echo) edit.current++
            setDraft(v)
          }}
          onValueCommit={([v]) => save(v, () => foodly.setMyRating(recipe.id, v))}
        />
      </div>
      {/* Stays mounted (disabled when unrated) so focus isn't dropped after removing. */}
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          className={sheet ? 'h-10' : undefined}
          disabled={disabled || unrated}
          onClick={() => save(null, () => foodly.clearMyRating(recipe.id))}
        >
          Entfernen
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

// Collaboration-aware visibility: private/shared show only the current user's
// own rating; collaborative shows the pooled average plus every rater grouped
// by role. visibleRating() encodes that rule.
function RatingDetails({
  recipe,
  value,
  layout,
  onChange,
}: {
  recipe: Recipe
  value: number | null
  layout: PanelVariant
  onChange?: (recipe: Recipe) => void
}) {
  const currentUserId = useCurrentUserId()
  const collaborative = collaborationState(recipe) === 'collaborative'
  const rows = collaborative ? ratingsByRole(recipe, currentUserId) : []

  return (
    <>
      {collaborative && value !== null && (
        <div className="mb-1.5 flex items-center justify-between font-medium">
          <span>
            Durchschnitt <span className="font-normal text-muted-foreground">({rows.length})</span>
          </span>
          <StarsValue value={value} />
        </div>
      )}

      <MyRatingInput recipe={recipe} layout={layout} onChange={onChange} />

      {ROLE_ORDER.map((role) => {
        const members = rows.filter((r) => r.role === role)
        if (members.length === 0) return null
        return (
          <div key={role}>
            <Separator className="my-3" />
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {ROLE_LABEL[role]}
            </p>
            <ul className="space-y-1.5">
              {members.map((r) => (
                <RaterRow key={r.user} id={r.user} rating={r.rating} isCurrent={r.user === currentUserId} />
              ))}
            </ul>
          </div>
        )
      })}
    </>
  )
}

// Always rendered, so an unrated recipe still offers a way to give the first rating.
// Popover on desktop, bottom sheet on phones (docs/design.md §7); the content is shared.
export function Rating({ recipe, onChange }: { recipe: Recipe; onChange?: (recipe: Recipe) => void }) {
  const currentUserId = useCurrentUserId()
  const value = visibleRating(recipe, currentUserId)

  return (
    // The sheet stays modal, unlike TimerPanel's: a short form gets the focus trap and focus return,
    // at the cost of timer toasts not being clickable while it is open.
    <ResponsivePanel
      // cursor-pointer is explicit until the lib ships it for interactive elements. On phones the hit
      // area grows to 40 px (docs/design.md §7); the negative margin keeps the row height.
      trigger={
        <TriggerButton
          variant="bare"
          aria-label={value === null ? 'Bewerten' : `Bewertung ${formatRating(value)} von 5`}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted focus-visible:ring-ring phone:-my-2 phone:min-h-10"
        >
          {/* Mockup: one star and the value, like the list rows; the popover keeps the details. */}
          <span aria-hidden className="inline-flex text-muted-foreground">
            {value === null ? <StarMeter value={0} /> : <RatingMeta value={value} />}
          </span>
          {value === null && <span className="text-muted-foreground">Bewerten</span>}
        </TriggerButton>
      }
      popover={{ 'aria-label': 'Bewertung', className: 'max-h-[60vh] w-72 overflow-y-auto' }}
      sheet={{ title: 'Bewertung', description: 'Eigene Bewertung abgeben' }}
    >
      {(variant) => <RatingDetails recipe={recipe} value={value} layout={variant} onChange={onChange} />}
    </ResponsivePanel>
  )
}
