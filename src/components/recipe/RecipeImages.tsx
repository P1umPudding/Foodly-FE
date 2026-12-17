import { cn } from '@postxl/ui-components'
import { RecipeImage } from './RecipeImage'
import { TriggerButton } from '../TriggerButton'
import { Skeleton } from '../Skeleton'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import type { ImageRef } from '../../api/protocol'

// Images get a muted backdrop so transparent PNGs don't show the page through them.
const BACKDROP = 'bg-foreground/5 dark:bg-muted'

// The detail head's main image, never cropped: its own aspect ratio, at most its natural size, at most 3/4 of the
// slot's width high (a 4:3 landscape fills the slot), centred. The backdrop sits on the <img>, so a transparent PNG
// shows it exactly in the image's size. Until it has loaded, the slot keeps the 4:3 skeleton; `cqw` sizes it (and the
// fallback) by the slot, since a percentage inside the fit-content button would resolve against nothing.
// Opens the lightbox at the first image.
export function RecipeHero({
  image,
  alt,
  onOpen,
  className,
}: {
  image: ImageRef
  alt: string
  onOpen: () => void
  className?: string
}) {
  return (
    <div className={cn('@container', className)}>
      <TriggerButton
        variant="bare"
        onClick={onOpen}
        aria-label="Foto groß ansehen"
        className="relative mx-auto block w-fit max-w-full cursor-zoom-in rounded-lg focus-visible:ring-ring"
      >
        <RecipeImage
          image={image}
          alt={image.name ?? alt}
          className={cn(
            'absolute top-0 left-0 block h-auto max-h-[75cqw] w-auto max-w-full rounded-lg opacity-0',
            'data-loaded:static data-loaded:opacity-100 motion-safe:transition-opacity motion-safe:duration-300',
            BACKDROP,
          )}
          placeholder={<Skeleton data-testid="hero-placeholder" className="aspect-[4/3] w-[100cqw] rounded-lg" />}
          fallbackClassName="aspect-[4/3] w-[100cqw] rounded-lg"
        />
      </TriggerButton>
    </div>
  )
}

// The gallery below the sections: all images in viewer order (the main image too), in one row of square tiles.
// `onOpen` gets the index within `images`, i.e. the lightbox index. A single image is already the hero, so no gallery.
export function RecipeImages({ images, onOpen }: { images: ImageRef[]; onOpen: (index: number) => void }) {
  const slots = useIsDesktop() ? 4 : 3
  if (images.length < 2) return null

  const visible = images.slice(0, slots)
  // The last tile still shows its own image under "+N", so it counts among the ones the number stands for.
  const more = images.length > slots ? images.length - slots + 1 : 0

  return (
    <div className="mt-8">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Fotos</h2>
        {/* Muted, not the mockup's subtle: subtle misses AA for small text (docs/design.md §2). */}
        <span className="text-sm tabular-nums text-muted-foreground">
          {images.length}
          <span className="sr-only"> Fotos insgesamt</span>
        </span>
      </div>
      <div className="grid grid-cols-4 gap-2 phone:grid-cols-3">
        {visible.map((image, i) => {
          const isMore = more > 0 && i === visible.length - 1
          return (
            <TriggerButton
              key={`${image.id}-${i}`}
              variant="bare"
              onClick={() => onOpen(i)}
              // The image itself is decorative (alt=""), so the button carries the name.
              aria-label={isMore ? `Alle ${images.length} Fotos ansehen` : `Foto ${i + 1} groß ansehen`}
              className={cn(
                'relative aspect-square cursor-zoom-in overflow-hidden rounded-lg focus-visible:ring-ring',
                BACKDROP,
              )}
            >
              <RecipeImage
                image={image}
                alt=""
                className="h-full w-full object-cover"
                fallbackClassName="h-full w-full"
              />
              {isMore && (
                // Same dark scrim in light and dark mode, like the lightbox, so raw black/white rather than tokens. 20 px is a
                // mockup exception to the type scale (docs/design.md §2, Schrift).
                <span
                  aria-hidden="true"
                  className="absolute inset-0 grid place-items-center bg-black/50 text-[20px] font-semibold tabular-nums text-white"
                >
                  +{more}
                </span>
              )}
            </TriggerButton>
          )
        })}
      </div>
    </div>
  )
}
