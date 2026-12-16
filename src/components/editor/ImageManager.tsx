import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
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

  // One after another, in the order picked: the first becomes the Titelbild, and a failure keeps the rest.
  const upload = async (files: File[]) => {
    setUploading(true)
    for (const file of files) {
      try {
        onAdd(await foodly.uploadImage(file))
      } catch (e) {
        toast.error(`Bild konnte nicht hochgeladen werden: ${errorMessage(e, 'unbekannter Fehler')}`)
      }
    }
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
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null)
  const activeIndex = order.findIndex((image) => image.id === activeId)
  const reduce = reducedMotion()

  return (
    <div ref={block} tabIndex={-1} className="group/images flex flex-col outline-none">
      {/* eslint-disable-next-line react/forbid-elements -- native file picker, @postxl/ui-components has no file input */}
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
          collisionDetection={closestCenter}
          accessibility={{ announcements, screenReaderInstructions }}
          onDragStart={({ active }) => setActiveId(active.id)}
          onDragCancel={() => setActiveId(null)}
          onDragEnd={({ active, over }) => {
            setActiveId(null)
            const from = order.findIndex((image) => image.id === active.id)
            const to = order.findIndex((image) => image.id === over?.id)
            if (from >= 0 && to >= 0 && from !== to) move(from, to)
          }}
        >
          <SortableContext items={order.map((image) => image.id)} strategy={rectSortingStrategy}>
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
            <DragOverlay dropAnimation={reduce ? null : undefined}>
              {activeIndex >= 0 && (
                <div
                  className={cn(
                    'size-full overflow-hidden shadow-xl ring-1 ring-black/10',
                    activeIndex === 0 ? 'rounded-lg' : 'rounded-md',
                    !reduce && 'scale-105',
                  )}
                >
                  <RecipeImage
                    image={order[activeIndex]}
                    alt=""
                    className="size-full object-cover"
                    fallbackClassName="size-full"
                  />
                </div>
              )}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      {/* Always mounted, so screen readers announce the upload when it starts. */}
      <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {uploading && (
          <>
            <Spinner className="mt-1.5 size-3.5" />
            <span className="mt-1.5">Lädt hoch …</span>
          </>
        )}
      </span>

      {order.length > 0 && (
        <p className="mt-1.5 text-xs text-muted-foreground">Ziehen zum Sortieren, antippen für weitere Aktionen.</p>
      )}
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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, active } = useSortable({
    id: image.id,
    transition: reduce ? null : undefined,
  })
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const removed = useRef(false)
  // Space starts or ends a keyboard drag; the button's own click on its keyup must not open the menu.
  const spaceClick = useRef(false)
  const label = positionLabel(index)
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
      // Transform, not Translate: a tile moving to or from position 1 takes that slot's size while sorting (its photo
      // is squeezed for the moment); translated only, the large Titelbild would cover the thumbnails.
      // eslint-disable-next-line react/forbid-dom-props -- dnd-kit moves the tiles by a per-frame transform
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'relative overflow-hidden',
        index === 0 ? HERO : THUMB,
        isDragging && 'border-2 border-dashed border-muted-foreground/60 bg-muted',
      )}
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
              isDragging && 'opacity-0',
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
    </div>
  )
}
