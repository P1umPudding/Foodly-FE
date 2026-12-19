import { Fragment, type ReactNode } from 'react'
import { cn } from '@postxl/ui-components'
import { Hash } from 'lucide-react'
import { useTags } from '../catalog/CatalogProvider'
import { useTagIcon } from '../hooks/useTagIcon'
import { markTagIconBroken } from '../api/assets'
import type { Tag } from '../api/protocol'
import { hasTagSymbol } from '../api/tags'
import { TAG_TOKEN, tokenTag } from '../lib/tagTokens'

// Tag icons are sized per context (body text vs. the larger meta vs. the title),
// but always through this one component so the dimensions live in one place and
// are never hand-written inline at each call site.
// `square` sizes the stand-in `Hash` icon, which has no aspect ratio of its own to keep.
const TAG_ICON_SIZE = {
  xs: { height: 'h-3', square: 'size-3', align: '' }, // tag chips (12 px)
  sm: { height: 'h-[1.15em]', square: 'size-[1.15em]', align: 'align-[-0.22em]' }, // ingredients, steps, notes
  md: { height: 'h-[1.2em]', square: 'size-[1.2em]', align: 'align-[-0.25em]' }, // time, portions, section headings
  lg: { height: 'h-[1.2em]', square: 'size-[1.2em]', align: 'align-[-0.23em]' }, // title (optically centred on cap height)
} as const

export type TagSize = keyof typeof TAG_ICON_SIZE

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
    <img
      src={src}
      alt={alt}
      onError={() => markTagIconBroken(tag)}
      className={cn('inline-block w-auto shrink-0', height, align)}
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
      nodes.push(full) // unknown tag → keep literal (incl. braces / leading !)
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
