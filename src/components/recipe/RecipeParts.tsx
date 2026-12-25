// The parts of a recipe page that don't depend on who is looking: shared by the detail page and the public view
// (`/r/:token`, #516).
import { Clock } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import type { Recipe } from '../../api/protocol'
import { formatRecipeTimes } from '../../api/views'
import { openExternal } from '../../native/openExternal'
import { isNative } from '../../native/platform'
import { Skeleton } from '../Skeleton'
import { TagText } from '../TagText'

// With a photo: image and infos side by side from 1100 px, stacked below (image max. 640 px wide). grid-cols-1 is
// minmax(0, 1fr): an implicit `auto` column would grow to the infos' min-content, and the size row's (a long size
// text that only truncates) is wider than a phone (#719).
export const HEAD_GRID = 'grid grid-cols-1 items-start gap-5 min-[1100px]:grid-cols-2 min-[1100px]:gap-8'
export const HERO_WIDTH = 'max-w-[640px] min-[1100px]:max-w-none'

export function RecipeSkeleton() {
  return (
    <div data-testid="detail-skeleton" className={HEAD_GRID}>
      <Skeleton className={cn('aspect-[4/3] w-full rounded-lg', HERO_WIDTH)} />
      <div className="space-y-3">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="mt-5 h-8 w-3/4" />
      </div>
    </div>
  )
}

// 26 px matches the text-2xl token; the 32 px of the photo-less head, the 650 weight, line height and tracking are
// spec values without a token. The arbitrary 32 px brings no line height, so without one a two-line title overlapped
// itself (body's 20 px).
export function RecipeTitle({ name, hasPhoto }: { name: string; hasPhoto: boolean }) {
  return (
    <h1
      // Leading after the size: tailwind-merge drops a line height that precedes a font size.
      className={cn(
        'mt-2.5 mb-2 font-[650] tracking-[-0.025em] text-foreground',
        hasPhoto ? 'text-2xl' : 'text-[32px]',
        'leading-[1.15]',
      )}
    >
      <TagText value={name} size="lg" />
    </h1>
  )
}

// Minutes win over the legacy free-text `time`: the editor only maintains the minutes, so `time` is shown only for old
// data without them. The free text may wrap, the minutes stay on one line like in the list.
export function RecipeTime({ recipe }: { recipe: Pick<Recipe, 'time' | 'workMinutes' | 'overallMinutes'> }) {
  const minutes = formatRecipeTimes(recipe.workMinutes, recipe.overallMinutes)
  const text = minutes ? (
    <span className="whitespace-nowrap tabular-nums">{minutes}</span>
  ) : (
    recipe.time && <TagText value={recipe.time} />
  )
  if (!text) return null
  return (
    <span data-testid="recipe-time" className="inline-flex items-center gap-1.5">
      <Clock className="size-4 shrink-0" />
      {text}
    </span>
  )
}

export function RecipeNotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null
  return (
    <ul className="mt-4 list-disc space-y-1 pl-[18px] text-base text-muted-foreground marker:text-subtle-foreground">
      {notes.map((note, i) => (
        <li key={i}>
          <TagText value={note} />
        </li>
      ))}
    </ul>
  )
}

const isUrl = (s: string) => /^https?:\/\//i.test(s.trim())

export function RecipeSource({ source }: { source: string | null }) {
  if (!source) return null
  return (
    <footer className="mt-7 text-sm text-muted-foreground">
      Quelle:{' '}
      {isUrl(source) ? (
        <a
          href={source}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
          onClick={
            isNative()
              ? (e) => {
                  e.preventDefault()
                  openExternal(e.currentTarget.href)
                }
              : undefined
          }
        >
          {source}
        </a>
      ) : (
        <TagText value={source} />
      )}
    </footer>
  )
}
