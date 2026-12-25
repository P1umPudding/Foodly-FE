import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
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
import { Label, Spinner, cn, toast } from '@postxl/ui-components'
import { ArrowLeft, ArrowRight, Camera, ImageIcon, Images, Plus, Star, Trash2 } from 'lucide-react'
import { foodly } from '../../api'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { reducedMotion } from '../../lib/reducedMotion'
import { isAndroid, isNative } from '../../native/platform'
import { MousePointerSensor } from '../dragSensors'
import { usePhotoCrop } from '../photo/usePhotoCrop'
import { RecipeImage } from '../recipe/RecipeImage'
import { ResponsiveMenu } from '../ResponsiveMenu'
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
  // Android's file chooser may leave out the camera (in the app it always does), so there the tile opens a menu with
  // both ways, and the inputs only do the work behind it (#962).
  const android = isAndroid()
  const cameraRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const [addOpen, setAddOpen] = useState(false)
  // The app's camera is open.
  const [taking, setTaking] = useState(false)
  // Last resort while the input is disabled and no image is left: the image block itself (not tabbable).
  const block = useRef<HTMLDivElement>(null)
  // After "Entfernen" the menu's trigger is gone. Focus goes to the upload, or to the Titelbild while the input is
  // disabled — never to the page. Moves keep the tile (and its trigger), so Radix returns focus there by itself.
  const focusAfterRemove = () => {
    const input = inputRef.current
    if (input && !input.disabled) (addRef.current ?? input).focus()
    else (block.current?.querySelector<HTMLElement>('[data-image-tile] button') ?? block.current)?.focus()
  }

  const uploadingFile = useRef(false)
  // After „Übernehmen“ the input is disabled by the upload, so the focus waits on the block, right before it.
  const {
    crop,
    opening,
    dialog: cropDialog,
  } = usePhotoCrop(() => (uploadingFile.current ? block.current?.focus() : focusAfterRemove()))

  // One after another, in the order picked: the first becomes the Titelbild, and a failure keeps the rest.
  const upload = async (picked: Blob[]) => {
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

  const pickFiles = (e: ChangeEvent<HTMLInputElement>) => {
    // Copied before the reset below: the FileList is live and would be empty afterwards.
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length > 0) void upload(files)
  }

  // Android. The menu may have been open already when the upload got locked (offline, saving).
  const locked = () => inputRef.current?.disabled !== false
  const takePhoto = async () => {
    if (locked()) return
    if (!isNative()) {
      cameraRef.current?.click()
      return
    }
    // From here on: the app is back on screen a moment before the plugin hands over the photo.
    setUploading(true)
    setTaking(true)
    let photo: Blob | null = null
    try {
      const { takeCameraPhoto, isCameraUnavailable } = await import('../../native/camera')
      try {
        photo = await takeCameraPhoto()
      } catch (e) {
        if (!isCameraUnavailable(e)) throw e
        toast.error('Kein Zugriff auf die Kamera. Du kannst ein Foto aus der Galerie wählen.')
      }
    } catch (e) {
      toast.error(`Foto konnte nicht aufgenommen werden: ${errorMessage(e, 'unbekannter Fehler')}`)
    }
    setTaking(false)
    if (photo) {
      await upload([photo])
      return
    }
    // The tile can take the focus only once it is enabled again.
    flushSync(() => setUploading(false))
    addRef.current?.focus()
  }

  // Position 1 is always the Titelbild: `mainImage` is the first, `images` the rest.
  const order = mainImage !== null ? [mainImage, ...images] : images
  const commit = (next: ImageRef[]) => onChange({ mainImage: next[0] ?? null, images: next.slice(1) })
  const move = (from: number, to: number) => commit(arrayMove(order, from, to))
  // On the phone a menu entry runs only once its sheet is gone; an upload may have added an image by then.
  const latest = useRef(order)
  latest.current = order
  const moveImage = (id: ImageRef['id'], to: number) => {
    const from = latest.current.findIndex((image) => image.id === id)
    if (from >= 0) commit(arrayMove(latest.current, from, to))
  }
  // The server assigns image ids, so an upload can't be queued (#356); the tiles dim with the disabled input.
  const offline = useOffline()
  const blocked = uploading || disabled || offline

  // The first image swaps the empty tile for the small one (e.g. an imported photo arriving meanwhile). An open menu
  // carries on there; the focus moves along, React fires no blur for the removed tile.
  const addFocused = useRef(false)
  const empty = order.length === 0
  useLayoutEffect(() => {
    if (addFocused.current && document.activeElement === document.body) addRef.current?.focus()
  }, [empty])
  // The app's camera, or a lock while the menu was open, disables the tile: then the focus waits on the block.
  const focusAdd = () => (locked() ? block.current : addRef.current)?.focus()

  const addTile = (className: string, content: ReactNode) =>
    android ? (
      <ResponsiveMenu
        title="Fotos hinzufügen"
        align="start"
        disabled={blocked}
        open={addOpen}
        onOpenChange={setAddOpen}
        trigger={
          <TriggerButton
            ref={addRef}
            id="image-upload"
            variant="bare"
            aria-label="Fotos hinzufügen"
            aria-describedby={offline ? 'image-upload-offline' : undefined}
            className={cn(TILE, className)}
            onFocus={() => (addFocused.current = true)}
            onBlur={() => (addFocused.current = false)}
          >
            {content}
          </TriggerButton>
        }
        items={[
          {
            label: 'Foto aufnehmen',
            icon: Camera,
            onSelect: () => void takePhoto(),
            focus: focusAdd,
          },
          {
            label: 'Aus Galerie wählen',
            icon: Images,
            onSelect: () => {
              if (!locked()) inputRef.current?.click()
            },
            focus: focusAdd,
          },
        ]}
      />
    ) : (
      <Label htmlFor="image-upload" className={cn(TILE, className)}>
        {content}
      </Label>
    )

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
        // The sidebar moves the focus to this id; on Android that is the tile.
        id={android ? undefined : 'image-upload'}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        aria-label="Fotos hinzufügen"
        aria-describedby={offline ? 'image-upload-offline' : undefined}
        disabled={blocked}
        // sr-only, not hidden: the input stays reachable by Tab; the tiles below show its focus. On Android the tile is
        // a button itself.
        className={android ? 'hidden' : 'sr-only'}
        onChange={pickFiles}
      />
      {android && !isNative() && (
        // eslint-disable-next-line no-restricted-syntax -- native camera picker, @postxl/ui-components has no file input
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Foto aufnehmen"
          disabled={blocked}
          className="hidden"
          onChange={pickFiles}
        />
      )}
      {offline && (
        <p id="image-upload-offline" className="mb-2 text-sm text-muted-foreground">
          Fotos hinzufügen ist offline nicht möglich.
        </p>
      )}

      {empty ? (
        addTile(
          'grid aspect-[4/3] w-full place-content-center justify-items-center gap-1.5 rounded-lg text-sm font-normal',
          <>
            <ImageIcon className="size-6" />
            <span>Fotos hinzufügen</span>
          </>,
        )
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
                  onMove={(to) => moveImage(image.id, to)}
                  onRemove={() => commit(latest.current.filter((im) => im.id !== image.id))}
                  onRemoved={focusAfterRemove}
                />
              ))}
              {addTile(cn(THUMB, 'grid place-items-center'), <Plus className="size-4" />)}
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
            <span className="mt-1.5">
              {taking ? 'Warten auf die Kamera …' : opening ? 'Foto wird geöffnet …' : 'Lädt hoch …'}
            </span>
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
  const isDesktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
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
      <ResponsiveMenu
        align="start"
        title={label}
        open={open}
        onOpenChange={(next) => {
          // The click after Space has picked the image up for sorting opens nothing.
          if (!isDesktop && spaceClick.current) spaceClick.current = false
          else setOpen(next)
        }}
        // A press on the trigger is a click on it, which toggles the menu itself.
        onInteractOutside={(e) => {
          if (e.target instanceof Node && trigger.current?.contains(e.target)) e.preventDefault()
        }}
        trigger={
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
            // Phone: the sheet's trigger toggles on this click itself (see onOpenChange).
            onClick={() => {
              if (!isDesktop) return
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
        }
        items={[
          ...(index > 0 ? [{ label: 'Als Titelbild', icon: Star, onSelect: () => onMove(0) }] : []),
          { label: 'Nach vorn', icon: ArrowLeft, disabled: index === 0, onSelect: () => onMove(index - 1) },
          { label: 'Nach hinten', icon: ArrowRight, disabled: index === count - 1, onSelect: () => onMove(index + 1) },
          { label: 'Entfernen', icon: Trash2, destructive: true, onSelect: onRemove, focus: onRemoved },
        ]}
      />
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
