import { Fragment, useCallback, type ReactNode } from 'react'
import { cn } from '@postxl/ui-components'
import { Hash } from 'lucide-react'
import { useTags } from '../catalog/CatalogProvider'
import { useTagIcon } from '../hooks/useTagIcon'
import { markTagIconBroken } from '../api/assets'
import type { Tag } from '../api/protocol'
import { hasTagSymbol, tagIconRef } from '../api/tags'
import { TAG_TOKEN, tokenTag } from '../lib/tagTokens'

// Tag icons are sized per context (body text vs. the larger meta vs. the title),
// but always through this one component so the dimensions live in one place and
// are never hand-written inline at each call site.
// `square` sizes the square symbols (line icons, the stand-in `Hash`); `height` the images, whose width follows.
const TAG_ICON_SIZE = {
  xs: { height: 'h-3.5', square: 'size-3.5', align: '' }, // tag chips (14 px, docs/design.md)
  option: { height: 'h-4', square: 'size-4', align: '' }, // the rows of the tag suggestions (16 px, #771)
  sm: { height: 'h-[1.15em]', square: 'size-[1.15em]', align: 'align-[-0.22em]' }, // ingredients, steps, notes
  md: { height: 'h-[1.2em]', square: 'size-[1.2em]', align: 'align-[-0.25em]' }, // time, portions, section headings
  lg: { height: 'h-[1.2em]', square: 'size-[1.2em]', align: 'align-[-0.23em]' }, // title (optically centred on cap height)
} as const

export type TagSize = keyof typeof TAG_ICON_SIZE

// Line symbols (`lucide:`, `tabler:`) draw in the text colour through <svg><use href={iconUrl}/></svg>; Fluent emoji keep
// their colours (the one exception to the colour rule, docs/design.md); the operator's SVG (`svg`/`svg:`) is an image.
export type TagSymbolKind = 'line' | 'emoji' | 'image'

export function tagSymbolKind(tag: Tag): TagSymbolKind {
  if (tag.svg !== null) return 'image'
  const ref = tagIconRef(tag) ?? ''
  if (/^(lucide|tabler):/.test(ref)) return 'line'
  return ref.startsWith('fluent:') ? 'emoji' : 'image'
}

// One symbol whose URL is known (useTagIcon). A file that fails marks the tag broken, so every place falls back.
// `className` applies to every kind, `kindClassName` per kind (the tile badge turns line art white, not emoji).
export function TagSymbol({
  tag,
  src,
  alt,
  className,
  kindClassName,
}: {
  tag: Tag
  src: string
  alt: string
  className?: string
  kindClassName?: Partial<Record<TagSymbolKind, string>>
}) {
  const { id, svg } = tag
  // React doesn't listen for `error` on <use>, so the listener goes on by hand.
  const watchUse = useCallback(
    (use: SVGUseElement | null) => use?.addEventListener('error', () => markTagIconBroken({ id, svg }), { once: true }),
    [id, svg],
  )
  const kind = tagSymbolKind(tag)
  if (kind === 'line')
    return (
      <svg
        viewBox="0 0 24 24"
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        className={cn(className, kindClassName?.line)}
      >
        {/* A new element per tag: React 18 can't remove the old listener from a reused one. */}
        <use key={`${id}\u0000${svg}`} ref={watchUse} href={src} />
      </svg>
    )
  return (
    <img
      src={src}
      loading="lazy"
      alt={alt}
      onError={() => markTagIconBroken(tag)}
      className={cn(className, kindClassName?.[kind])}
    />
  )
}

// `fallback` shows while the icon loads (REST) and when it can't be shown, so a
// missing icon never renders as a broken image. `hashFallback`: a tag without an icon (`svg: null`, e.g. a free tag,
// #568) shows Lucide `Hash` instead; one whose icon is still loading or broken still gets `fallback`.
export function TagIcon({
  tag,
  alt,
  size = 'sm',
  fallback = null,
  hashFallback = false,
}: {
  tag: Tag
  alt: string
  size?: TagSize
  fallback?: ReactNode
  hashFallback?: boolean
}) {
  const src = useTagIcon(tag)
  const { height, square, align } = TAG_ICON_SIZE[size]
  if (!src) {
    if (hashFallback && !hasTagSymbol(tag))
      return (
        <Hash
          role={alt ? 'img' : undefined}
          aria-label={alt || undefined}
          aria-hidden={alt ? undefined : true}
          className={cn('inline-block shrink-0 text-muted-foreground', square, align)}
        />
      )
    return <>{fallback}</>
  }
  return (
    <TagSymbol
      tag={tag}
      src={src}
      alt={alt}
      className={cn('inline-block shrink-0', align)}
      kindClassName={{ line: square, emoji: cn('w-auto', height), image: cn('w-auto', height) }}
    />
  )
}

// Render a recipe-authored string, replacing {tagId}/{!tagId} tokens. Text tags
// inherit the surrounding style; image tags render via <TagIcon> at `size`.
export function TagText({ value, size = 'sm' }: { value: string; size?: TagSize }) {
  const { byId } = useTags()
  const nodes: Array<string | JSX.Element> = []
  let last = 0

  for (const m of value.matchAll(TAG_TOKEN)) {
    const [full, bang, id] = m
    const start = m.index ?? 0
    if (start > last) nodes.push(value.slice(last, start))

    const token = tokenTag(id, byId)
    if (!token) {
      nodes.push(id) // not in the catalog → its name: GET /tags leaves out only unused tags without a symbol (#610)
    } else if (bang === '!' || !hasTagSymbol(token.tag)) {
      nodes.push(token.name) // forced name, or no symbol → name without braces
    } else {
      nodes.push(<TagIcon tag={token.tag} alt={token.name} size={size} fallback={token.name} />)
    }
    last = start + full.length
  }
  if (last < value.length) nodes.push(value.slice(last))

  return (
    <>
      {nodes.map((n, i) => (
        <Fragment key={i}>{n}</Fragment>
      ))}
    </>
  )
}
