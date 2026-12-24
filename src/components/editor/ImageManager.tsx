import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type ClientRect,
  type CollisionDetection,
  type DropAnimation,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  type SortingStrategy,
} from '@dnd-kit/sortable'
import { CSS, getEventCoordinates, type Coordinates } from '@dnd-kit/utilities'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Label,
  Spinner,
  cn,
  toast,
} from '@postxl/ui-components'
import { ArrowLeft, ArrowRight, ImageIcon, Plus, Star, Trash2 } from 'lucide-react'
import { foodly } from '../../api'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { reducedMotion } from '../../lib/reducedMotion'
import { usePhotoCrop } from '../photo/usePhotoCrop'
import { RecipeImage } from '../recipe/RecipeImage'
import { TriggerButton } from '../TriggerButton'
import type { ImageRef } from '../../api/protocol'

// Dims an upload tile while the (sr-only) file input is disabled: uploading, "Fertig" running, or the editor locked
// during Anlegen.
const TILE =
  'cursor-pointer border border-dashed border-input text-muted-foreground hover:bg-hover group-has-[input:disabled]/images:pointer-events-none group-has-[input:disabled]/images:opacity-50 group-has-[input:focus-visible]/images:border-ring group-has-[input:focus-visible]/images:ring-[3px] group-has-[input:focus-visible]/images:ring-ring/50'

// Position 1 spans the row (the Titelbild), the rest are thumbnails. One grid for all, so a tile keeps its DOM node
// (and its focus) when it moves to or from position 1.
const HERO = 'col-span-4 aspect-[4/3] rounded-lg phone:col-span-5 phone:aspect-video'
const THUMB = 'aspect-square rounded-md'

const positionLabel = (index: number) => (index === 0 ? 'Titelbild' : `Bild ${index + 1}`)

// Mouse and pen: a short move starts the drag, a plain click opens the menu. Touch goes through TouchSensor instead
// (long press), which can stop the page from scrolling once the drag runs; a pointer drag can't without
// `touch-action: none`, and that would block scrolling over the images.
class MousePointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent: e }: ReactPointerEvent) => e.pointerType !== 'touch' && e.isPrimary && e.button === 0,
    },
  ]
}

const announcements: Announcements = {
  onDragStart: ({ active }) => `${positionLabel(active.data.current?.sortable.index ?? 0)} aufgenommen.`,
  onDragOver: ({ over }) => (over ? `Position ${(over.data.current?.sortable.index ?? 0) + 1}.` : undefined),
  onDragEnd: ({ over }) =>
    over
      ? `Abgelegt an Position ${(over.data.current?.sortable.index ?? 0) + 1}.`
      : 'Abgelegt, Reihenfolge unverändert.',
  onDragCancel: () => 'Verschieben abgebrochen, Reihenfolge unverändert.',
}
// Only the thumbnails sort among themselves (all the same size, so they just slide). A move to or from position 1
// doesn't shift anything while dragging: the Titelbild slot and the row keep their sizes, the target gets a frame
// (#643). Scaled into the other zone's size, a tile would float over the row and the hint.
const rowSortingStrategy: SortingStrategy = (args) => {
  if (args.index === 0 || args.activeIndex <= 0 || args.overIndex <= 0) return null
  const shift = rectSortingStrategy(args)
  return shift && { ...shift, scaleX: 1, scaleY: 1 }
}

// The slot under the finger is the target, whatever the size of the dragged image; in the gap between two tiles the
// nearest one. Let go outside the images, nothing moves.
const GAP_SLACK = 8
const collisionDetection: CollisionDetection = (args) => {
  // The keyboard lines the overlay's top-left corner up with the chosen slot (`sortableKeyboardCoordinates`); its
  // centre would lie on another tile while a Titelbild-sized overlay sits on a thumbnail.
  const p = args.pointerCoordinates ?? { x: args.collisionRect.left + 1, y: args.collisionRect.top + 1 }
  const under = pointerWithin({ ...args, pointerCoordinates: p })
  if (under.length > 0) return under
  const near = [...args.droppableRects.values()].some(
    (r) =>
      p.x >= r.left - GAP_SLACK &&
      p.x <= r.right + GAP_SLACK &&
      p.y >= r.top - GAP_SLACK &&
      p.y <= r.bottom + GAP_SLACK,
  )
  if (!near) return []
  const point: ClientRect = { left: p.x, right: p.x, top: p.y, bottom: p.y, width: 0, height: 0 }
  return closestCenter({ ...args, collisionRect: point })
}

// dnd-kit moves the overlay's wrapper onto the tile's final slot; the card inside (`DragCard`) shrinks or grows back
// into the wrapper at the same time, to the slot's size. Its last props are frozen during the drop, so a cancel over
// the other zone would otherwise fly home at that zone's size.
const hideTile = defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } })
const dropAnimation: DropAnimation = {
  // The card's own size transition takes as long.
  duration: 150,
  sideEffects: (args) => {
    const card = args.dragOverlay.node.querySelector<HTMLElement>('[data-drag-card]')
    if (card) {
      card.style.left = card.style.top = '0px'
      card.style.width = `${args.active.rect.width}px`
      card.style.height = `${args.active.rect.height}px`
    }
    return hideTile(args)
  },
}

// `start`: the dragged tile's rect, `at`: where the drag started (the keyboard has no point).
type Drag = { id: UniqueIdentifier; start: DOMRect | null; at: Coordinates | null }
type Target = { width: number; height: number; hero: boolean }

const screenReaderInstructions = {
  draggable:
    'Leertaste: Bild aufnehmen, dann mit den Pfeiltasten verschieben und mit Leertaste ablegen, Escape bricht ab. Eingabetaste: Menü.',
}

// Uploads land in the image store immediately (POST /images); the draft holds the returned ref and only its id goes
// out on save. The editor deletes an upload that never gets saved (`UploadCleanup`, #555).
export function ImageManager({
  mainImage,
  images,
  onChange,
  onAdd,
  onUploadingChange,
  disabled = false,
}: {
  mainImage: ImageRef | null
  images: ImageRef[]
  onChange: (patch: { mainImage?: ImageRef | null; images?: ImageRef[] }) => void
  // Applied to the current draft (not these props), so several uploads in a row don't overwrite each other.
  onAdd: (image: ImageRef) => void
  // The editor holds "Fertig"/"Anlegen" while uploads run: leaving earlier would drop the photos still on their way.
  onUploadingChange?: (uploading: boolean) => void
  // While "Fertig" waits for the save: a photo picked now would land after the editor left.
  disabled?: boolean
}) {
  const [uploading, setUploadingState] = useState(false)
  const setUploading = (next: boolean) => {
    setUploadingState(next)
    onUploadingChange?.(next)
  }
  // Unmounted mid-upload (the editor itself stays): don't leave "Fertig"/"Anlegen" held for good.
  const uploadingChange = useRef(onUploadingChange)
  uploadingChange.current = onUploadingChange
  useEffect(() => {
    return () => uploadingChange.current?.(false)
  }, [])

  const inputRef = useRef<HTMLInputElement>(null)
  // Last resort while the input is disabled and no image is left: the image block itself (not tabbable).
  const block = useRef<HTMLDivElement>(null)
  // After "Entfernen" the menu's trigger is gone. Focus goes to the file input, or to the Titelbild while the input is
  // disabled — never to the page. Moves keep the tile (and its trigger), so Radix returns focus there by itself.
  const focusAfterRemove = () => {
    const input = inputRef.current
    if (input && !input.disabled) input.focus()
    else (block.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? block.current)?.focus()
  }

  const uploadingFile = useRef(false)
  // After „Übernehmen“ the input is disabled by the upload, so the focus waits on the block, right before it.
  const {
    crop,
    opening,
    dialog: cropDialog,
  } = usePhotoCrop(() => (uploadingFile.current ? block.current?.focus() : focusAfterRemove()))

  // One after another, in the order picked: the first becomes the Titelbild, and a failure keeps the rest.
  const upload = async (picked: File[]) => {
    // Already now: leaving while the photo opens or is being cut would drop it too.
    setUploading(true)
    let files: Blob[] = picked
    // Several at once would be one dialog after another (#867).
    if (picked.length === 1) {
      const photo = await crop(picked[0])
      files = photo ? [photo] : []
    }
    uploadingFile.current = files.length > 0
    for (const file of files) {
      try {
        onAdd(await foodly.uploadImage(file))
      } catch (e) {
        toast.error(`Bild konnte nicht hochgeladen werden: ${errorMessage(e, 'unbekannter Fehler')}`)
      }
    }
    uploadingFile.current = false
    setUploading(false)
  }

  // Position 1 is always the Titelbild: `mainImage` is the first, `images` the rest.
  const order = mainImage !== null ? [mainImage, ...images] : images
  const commit = (next: ImageRef[]) => onChange({ mainImage: next[0] ?? null, images: next.slice(1) })
  const move = (from: number, to: number) => commit(arrayMove(order, from, to))
  // The server assigns image ids, so an upload can't be queued (#356); the tiles dim with the disabled input.
  const offline = useOffline()

  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter stays with the menu.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )
  const [drag, setDrag] = useState<Drag | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const activeIndex = order.findIndex((image) => image.id === drag?.id)
  const reduce = reducedMotion()

  return (
    <div ref={block} tabIndex={-1} className="group/images flex flex-col outline-none">
      {/* eslint-disable-next-line no-restricted-syntax -- native file picker, @postxl/ui-components has no file input */}
      <input
        ref={inputRef}
        id="image-upload"
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        aria-label="Fotos hinzufügen"
        aria-describedby={offline ? 'image-upload-offline' : undefined}
        disabled={uploading || disabled || offline}
        // sr-only, not hidden: the input stays reachable by Tab; the tiles below show its focus.
        className="sr-only"
        onChange={(e) => {
          // Copied before the reset below: the FileList is live and would be empty afterwards.
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0) void upload(files)
        }}
      />
      {offline && (
        <p id="image-upload-offline" className="mb-2 text-sm text-muted-foreground">
          Fotos hinzufügen ist offline nicht möglich.
        </p>
      )}

      {order.length === 0 ? (
        <Label
          htmlFor="image-upload"
          className={cn(
            TILE,
            'grid aspect-[4/3] w-full place-content-center justify-items-center gap-1.5 rounded-lg font-normal',
          )}
        >
          <ImageIcon className="size-6" />
          <span>Fotos hinzufügen</span>
        </Label>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          accessibility={{ announcements, screenReaderInstructions }}
          onDragStart={({ active, activatorEvent }) => {
            // Measured here: dnd-kit's own `active.rect` is the overlay's, not yet laid out at this point.
            const tile =
              activatorEvent.target instanceof Element ? activatorEvent.target.closest('[data-image-tile]') : null
            setDrag({
              id: active.id,
              start: tile?.getBoundingClientRect() ?? null,
              at: getEventCoordinates(activatorEvent),
            })
            setTarget(null)
          }}
          onDragOver={({ over }) =>
            setTarget(
              over && {
                width: over.rect.width,
                height: over.rect.height,
                hero: over.data.current?.sortable.index === 0,
              },
            )
          }
          onDragCancel={() => setDrag(null)}
          onDragEnd={({ active, over }) => {
            setDrag(null)
            const from = order.findIndex((image) => image.id === active.id)
            const to = order.findIndex((image) => image.id === over?.id)
            if (from >= 0 && to >= 0 && from !== to) move(from, to)
          }}
        >
          <SortableContext items={order.map((image) => image.id)} strategy={rowSortingStrategy}>
            {/* The long-press sort keeps the page's touch-action, so the content's rubber band must skip it (#628). */}
            <div data-no-rubber-band className="relative grid grid-cols-4 gap-1.5 phone:grid-cols-5">
              {order.map((image, i) => (
                <SortableImage
                  key={image.id}
                  image={image}
                  index={i}
                  count={order.length}
                  reduce={reduce}
                  onMove={(to) => move(i, to)}
                  onRemove={() => commit(order.filter((im) => im.id !== image.id))}
                  onRemoved={focusAfterRemove}
                />
              ))}
              <Label htmlFor="image-upload" className={cn(TILE, THUMB, 'grid place-items-center')}>
                <Plus className="size-4" />
              </Label>
              {/* Marks the slot, not the image: whatever is dragged there becomes the Titelbild. */}
              <span
                aria-hidden
                className="pointer-events-none absolute top-2 left-2 rounded-sm bg-black/55 px-1.5 py-0.5 text-xs font-semibold text-white"
              >
                Titelbild
              </span>
            </div>
          </SortableContext>
          {createPortal(
            <DragOverlay dropAnimation={reduce ? null : dropAnimation} transition={reduce ? 'none' : undefined}>
              {drag && activeIndex >= 0 && (
                <DragCard
                  image={order[activeIndex]}
                  drag={drag}
                  target={target}
                  hero={activeIndex === 0}
                  reduce={reduce}
                />
              )}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      {/* Always mounted, so screen readers announce the upload when it starts. */}
      <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {uploading && !cropDialog && (
          <>
            <Spinner className="mt-1.5 size-3.5" />
            <span className="mt-1.5">{opening ? 'Foto wird geöffnet …' : 'Lädt hoch …'}</span>
          </>
        )}
      </span>

      {order.length > 0 && (
        <p className="mt-1.5 text-xs text-muted-foreground">Ziehen zum Sortieren, antippen für weitere Aktionen.</p>
      )}
      {cropDialog}
    </div>
  )
}

// The one visible copy of the dragged image. dnd-kit fixes the overlay to the dragged tile's size and measures its only
// child for the drop; the card inside takes the size of the slot it is over (Titelbild or thumbnail), around the point
// the finger holds, so the finger keeps holding the same spot of the photo.
function DragCard({
  image,
  drag: { start, at },
  target,
  hero,
  reduce,
}: {
  image: ImageRef
  drag: Drag
  target: Target | null
  hero: boolean
  reduce: boolean
}) {
  // Share (0..1) of the photo under the finger. The keyboard has none: it lines the overlay up with the target's
  // top-left corner (`sortableKeyboardCoordinates`), so the card grows from there.
  const share = (v: number | undefined, from: number, size: number) =>
    v === undefined || size === 0 ? 0 : Math.min(1, Math.max(0, (v - from) / size))
  const size = start && target && { width: target.width, height: target.height }
  return (
    // Stays the overlay's only child and keeps the dragged tile's size: dnd-kit measures it for the drop.
    <div className="relative size-full">
      <div
        data-drag-card
        // eslint-disable-next-line no-restricted-syntax -- the size of the slot under the finger, measured while dragging
        style={
          start && size
            ? {
                ...size,
                left: share(at?.x, start.left, start.width) * (start.width - size.width),
                top: share(at?.y, start.top, start.height) * (start.height - size.height),
              }
            : undefined
        }
        className={cn(
          'absolute inset-0 overflow-hidden shadow-xl ring-1 ring-black/10',
          (target ? target.hero : hero) ? 'rounded-lg' : 'rounded-md',
          !reduce && 'transition-[width,height,left,top] duration-150 ease-out',
        )}
      >
        <RecipeImage image={image} alt="" className="size-full object-cover" fallbackClassName="size-full" />
      </div>
    </div>
  )
}

// The image itself is the menu trigger (mockup: "Bild antippen") and the drag handle. The menu opens on click rather
// than Radix's pointerdown, so a press that turns into a drag doesn't open it; Enter still opens it by keyboard,
// Space picks the image up.
function SortableImage({
  image,
  index,
  count,
  reduce,
  onMove,
  onRemove,
  onRemoved,
}: {
  image: ImageRef
  index: number
  count: number
  reduce: boolean
  onMove: (to: number) => void
  onRemove: () => void
  onRemoved: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, active, over, activeIndex, overIndex } =
    useSortable({
      id: image.id,
      transition: reduce ? null : undefined,
    })
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const removed = useRef(false)
  // Space starts or ends a keyboard drag; the button's own click on its keyup must not open the menu.
  const spaceClick = useRef(false)
  const label = positionLabel(index)
  // Sorting within the row slides the placeholder into the target slot; to or from the Titelbild the target slot itself
  // is marked.
  const inRow = activeIndex > 0 && overIndex > 0
  const isTarget = over !== null && over.id !== active?.id && (inRow ? isDragging : over.id === image.id)
  // A menu left open on this tile would stay anchored to the invisible placeholder.
  useEffect(() => {
    if (isDragging) setOpen(false)
  }, [isDragging])

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ') spaceClick.current = true
    // A keyboard drag owns the keys (arrows, Space, Enter, Escape) until it ends; Radix would open the menu.
    if (active !== null) return e.preventDefault()
    if (e.key === ' ') {
      listeners?.onKeyDown?.(e)
      e.preventDefault()
    }
  }

  return (
    <div
      ref={setNodeRef}
      // Transform, not Translate: after a drop a tile that changed zones slides from its old slot's size into the new
      // one (scaled from its top-left corner); while dragging only thumbnails move, unscaled (`rowSortingStrategy`).
      // eslint-disable-next-line no-restricted-syntax -- dnd-kit moves the tiles by a per-frame transform
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-image-tile
      className={cn('relative origin-top-left overflow-hidden', index === 0 ? HERO : THUMB, isDragging && 'bg-muted')}
    >
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <TriggerButton
            ref={trigger}
            variant="bare"
            {...attributes}
            aria-roledescription="sortierbares Bild"
            aria-label={label}
            className={cn(
              'block size-full cursor-pointer touch-manipulation select-none [-webkit-touch-callout:none]',
              isDragging && 'opacity-30',
            )}
            onPointerDown={(e) => {
              spaceClick.current = false
              listeners?.onPointerDown?.(e)
              e.preventDefault()
            }}
            onTouchStart={(e) => listeners?.onTouchStart?.(e)}
            onKeyDown={onKeyDown}
            // The keyup's click (if any) has run by the next task; a flag left over would swallow a later click.
            onKeyUp={(e) => {
              if (e.key === ' ') setTimeout(() => (spaceClick.current = false))
            }}
            onClick={() => {
              if (spaceClick.current) spaceClick.current = false
              else setOpen((o) => !o)
            }}
          >
            <RecipeImage
              image={image}
              alt=""
              className="pointer-events-none size-full object-cover"
              fallbackClassName="size-full"
            />
          </TriggerButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          // A press on the trigger is a click on it, which toggles the menu itself.
          onInteractOutside={(e) => {
            if (e.target instanceof Node && trigger.current?.contains(e.target)) e.preventDefault()
          }}
          onCloseAutoFocus={(e) => {
            if (removed.current) {
              e.preventDefault()
              onRemoved()
            }
            removed.current = false
          }}
        >
          {index > 0 && (
            <DropdownMenuItem className="gap-2" onSelect={() => onMove(0)}>
              <Star className="size-4" />
              Als Titelbild
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="gap-2" disabled={index === 0} onSelect={() => onMove(index - 1)}>
            <ArrowLeft className="size-4" />
            Nach vorn
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2" disabled={index === count - 1} onSelect={() => onMove(index + 1)}>
            <ArrowRight className="size-4" />
            Nach hinten
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            className="gap-2"
            onSelect={() => {
              removed.current = true
              onRemove()
            }}
          >
            <Trash2 className="size-4" />
            Entfernen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {isTarget && (
        <span
          data-drop-target
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-dashed border-foreground/70"
        />
      )}
    </div>
  )
}
