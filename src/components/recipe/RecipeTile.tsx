import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Clock } from 'lucide-react'
import { TagText } from '../TagText'
import { RatingMeta } from './Stars'
import { RoleCollabIndicator } from './RoleCollabIndicator'
import { CategoryLine } from './CategoryDots'
import { PrivateMark } from './PrivateMark'
import { TileTagBadge } from './TileTagBadge'
import { formatMinutes, visibleRating } from '../../api/views'
import { useRecipeImageSrc } from './useRecipeImageSrc'
import { useCurrentUserId, useUser } from '../../catalog/CatalogProvider'
import { useImageFailed } from './failedImages'
import type { Recipe, UserCategory } from '../../api/protocol'

// Shared with the tile skeleton, whose line boxes take one line of each so it ends where a tile ends.
export const TILE_TITLE_TEXT = 'text-[17px] leading-tight phone:text-lg'
export const TILE_META_TEXT = 'text-sm phone:text-xs'

// The look of a tile, without anything that needs a session: the public category (#881) shows it as it is. Without a
// displayable photo the tile is a quiet typographic one (the name in the media slot, no second title) — never a fake
// image, and no category tint. `meta` follows the time, `lead` stands above the title, `badge` on the media slot.
export function TileCard({
  to,
  state,
  recipe,
  meta,
  lead,
  badge,
}: {
  to: string
  state?: unknown
  recipe: Pick<Recipe, 'name' | 'mainImage' | 'overallMinutes'>
  meta?: ReactNode
  lead?: ReactNode
  badge?: ReactNode
}) {
  const src = useRecipeImageSrc(recipe.mainImage)
  // A photo that fails to load turns the tile into the typographic one.
  const { failed, onError } = useImageFailed(src)
  const photo = failed ? null : src
  const time = formatMinutes(recipe.overallMinutes)

  return (
    <Link
      to={to}
      state={state}
      className="group relative flex min-w-0 flex-col gap-2 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="aspect-[4/3] overflow-hidden rounded-lg bg-muted">
        {photo !== null ? (
          <img
            src={photo}
            alt=""
            loading="lazy"
            onError={onError}
            className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-end p-4 transition-colors group-hover:bg-foreground/5">
            <span
              data-testid="tile-type-name"
              className="line-clamp-3 break-words hyphens-auto text-[22px] leading-[1.15] font-[750] tracking-[-0.02em] text-muted-foreground phone:text-[17px]"
            >
              <TagText value={recipe.name} size="lg" />
            </span>
          </div>
        )}
      </div>

      {/* Title first in the DOM so the link reads name-first; the category line moves up visually. */}
      <div className="flex min-w-0 flex-col gap-0.5">
        {photo !== null && (
          <span className={`line-clamp-2 break-words hyphens-auto font-bold tracking-[-0.015em] ${TILE_TITLE_TEXT}`}>
            <TagText value={recipe.name} size="lg" />
          </span>
        )}
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground phone:gap-x-2 ${TILE_META_TEXT}`}
        >
          {time && (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {time}
            </span>
          )}
          {meta}
        </div>
        {lead && <div className="order-first min-w-0">{lead}</div>}
      </div>
      {/* Last in the DOM, so the link reads name-first; placed on the media slot's top right, which is the tile's
          own top right (the tile is relative). Outside the <img>, so the photo's hover zoom leaves it in place. */}
      {badge}
    </Link>
  )
}

// One recipe in the "Kacheln" view. `categories` are the ones to name (minus the surrounding group).
export function RecipeTile({
  recipe,
  categories = [],
  onlyMe = false,
}: {
  recipe: Recipe
  categories?: UserCategory[]
  onlyMe?: boolean
}) {
  const me = useCurrentUserId()
  const owner = useUser(recipe.owner)
  const rating = visibleRating(recipe, me)
  const ownerName = recipe.owner !== me ? owner?.name : undefined

  return (
    <TileCard
      to={`/recipes/${recipe.id}`}
      recipe={recipe}
      meta={
        <>
          {rating !== null && <RatingMeta value={rating} />}
          {ownerName && <span>von {ownerName}</span>}
          <RoleCollabIndicator recipe={recipe} />
          {onlyMe && <PrivateMark />}
        </>
      }
      lead={categories.length > 0 && <CategoryLine categories={categories} />}
      badge={<TileTagBadge tags={recipe.tags} />}
    />
  )
}
