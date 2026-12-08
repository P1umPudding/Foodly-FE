import { Fragment, type ReactNode } from 'react'
import { cn } from '@postxl/ui-components'
import { useTags } from '../catalog/CatalogProvider'
import { useTagIcon } from '../hooks/useTagIcon'
import { markTagIconBroken } from '../api/assets'
import type { Tag } from '../api/protocol'
import { TAG_TOKEN } from '../lib/tagTokens'

// Tag icons are sized per context (body text vs. the larger meta vs. the title),
// but always through this one component so the dimensions live in one place and
// are never hand-written inline at each call site.
const TAG_ICON_SIZE = {
  xs: { height: 'h-3', align: '' }, // tag chips (12 px)
  sm: { height: 'h-[1.15em]', align: 'align-[-0.22em]' }, // ingredients, steps, notes
  md: { height: 'h-[1.2em]', align: 'align-[-0.25em]' }, // time, portions, section headings
  lg: { height: 'h-[1.2em]', align: 'align-[-0.23em]' }, // title (optically centred on cap height)
} as const

export type TagSize = keyof typeof TAG_ICON_SIZE

// `fallback` shows while the icon loads (REST) and when it can't be shown, so a
// missing icon never renders as a broken image.
export function TagIcon({
  tag,
  alt,
  size = 'sm',
  fallback = null,
}: {
  tag: Tag
  alt: string
  size?: TagSize
  fallback?: ReactNode
}) {
  const src = useTagIcon(tag)
  if (!src) return <>{fallback}</>
  const { height, align } = TAG_ICON_SIZE[size]
  // Backend SVGs keep their own colours (currentColor doesn't reach into an <img>), so a dark icon gets a light disc
  // in dark mode (#388). It sits on a wrapper because rounding the <img> would crop the icon, and it is a ring rather
  // than padding so the icon keeps its size and lines don't move. The wrapper has no line box, so its baseline is
  // its bottom edge, as the <img>'s was: the align classes behave the same.
  return (
    <span
      className={cn(
        'inline-block shrink-0 dark:rounded-full dark:bg-tag-icon-bg dark:ring-2 dark:ring-tag-icon-bg',
        align,
      )}
    >
      <img src={src} alt={alt} onError={() => markTagIconBroken(tag)} className={`block w-auto ${height}`} />
    </span>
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

    const tag: Tag | undefined = byId[id]
    if (!tag) {
      nodes.push(full) // unknown tag → keep literal (incl. braces / leading !)
    } else if (bang === '!' || tag.svg === null) {
      nodes.push(id) // forced name, or no image → name without braces
    } else {
      nodes.push(<TagIcon tag={tag} alt={id} size={size} fallback={id} />)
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
