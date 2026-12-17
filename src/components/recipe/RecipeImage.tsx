import { forwardRef, useState, type ReactNode } from 'react'
import { ImageOff } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import type { ImageRef } from '../../api/protocol'
import { useImageFailed } from './failedImages'
import { useRecipeImageSrc } from './useRecipeImageSrc'

// A recipe image that turns into a placeholder when it can't be loaded, instead of a broken image.
// `className` styles the <img>; `fallbackClassName` sizes the default placeholder (the image's own size
// often doesn't fit it, e.g. w-auto on the detail hero). `placeholder` stands after the <img> until it has loaded; the
// loaded <img> carries `data-loaded`, so the caller can hide it until then.
export const RecipeImage = forwardRef<
  HTMLImageElement,
  {
    image: ImageRef
    alt: string
    className?: string
    fallbackClassName?: string
    fallback?: ReactNode
    placeholder?: ReactNode
    onClick?: (e: React.MouseEvent<HTMLElement>) => void
    onLoad?: () => void
  }
>(function RecipeImage({ image, alt, className, fallbackClassName, fallback, placeholder, onClick, onLoad }, ref) {
  const src = useRecipeImageSrc(image)!
  const { failed, onError } = useImageFailed(src)
  // Per src, so a switch to another image shows the placeholder again until that one has loaded.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const loaded = loadedSrc === src

  if (!failed) {
    return (
      <>
        <img
          ref={ref}
          src={src}
          alt={alt}
          data-loaded={loaded || undefined}
          onClick={onClick}
          onLoad={() => {
            setLoadedSrc(src)
            onLoad?.()
          }}
          onError={onError}
          className={className}
        />
        {!loaded && placeholder}
      </>
    )
  }
  if (fallback !== undefined) return <>{fallback}</>
  return (
    <div
      data-testid="image-fallback"
      onClick={onClick}
      {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
      className={cn('flex items-center justify-center bg-muted text-muted-foreground/40', fallbackClassName)}
    >
      <ImageOff className="size-6" />
    </div>
  )
})
