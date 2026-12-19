// The tile's tags as a badge on the top right of its media slot (Kolja, 16.12.2026, #691): the same pick as the list
// rows (pickListTags), white on a dark, blurred, half-transparent ground so it reads on light and dark photos alike.
// It takes no taps (pointer-events-none): a tap on it opens the recipe like the rest of the tile, so it has no
// tooltip either; the symbols carry their names as labels.
import { useRef } from 'react'
import { cn } from '@postxl/ui-components'
import { useTags } from '../../catalog/CatalogProvider'
import { useTagIconState } from '../../hooks/useTagIcon'
import { TagSymbol } from '../TagText'
import type { Tag, TagId } from '../../api/protocol'
import { listTag, pickListTags } from './listTags'
import { tagName } from '../../api/tags'
import { useOverflows } from './ListTags'

const FADE = '[mask-image:linear-gradient(to_right,#000_calc(100%-12px),transparent)]'

export function TileTagBadge({ tags }: { tags: TagId[] }) {
  const { byId } = useTags()
  const { icons, text, more } = pickListTags(tags, byId)
  if (icons.length === 0 && text === null) return null
  return (
    <span
      data-testid="tile-tag-badge"
      className="pointer-events-none absolute top-2 right-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full bg-[rgb(60_60_60/0.45)] px-1.5 py-0.5 text-[10px] leading-[13px] font-semibold text-white backdrop-blur-[8px]"
    >
      {icons.map((t) => (
        <BadgeSymbol key={t} tag={listTag(t, byId)} />
      ))}
      {text !== null && <BadgeText name={tagName(listTag(text, byId))} />}
      {more > 0 && (
        <span className="shrink-0 tabular-nums">
          {/* Text for screen readers, not aria-label: ARIA doesn't name a plain span. */}
          <span aria-hidden>+{more}</span>
          <span className="sr-only">{more} weitere Tags</span>
        </span>
      )}
    </span>
  )
}

// Line symbols draw white on the dark ground, the operator's SVGs (dark line art) are turned white by brightness-0
// invert; Fluent emoji keep their colours (docs/design.md). Loading keeps its slot,
// a failed icon reads as its name.
function BadgeSymbol({ tag }: { tag: Tag }) {
  const src = useTagIconState(tag)
  const name = tagName(tag)
  if (src === null) return <BadgeText name={name} />
  return (
    <span role="img" aria-label={name} data-testid="tile-tag-symbol" className="inline-flex size-[13px] shrink-0">
      {src && (
        <TagSymbol
          tag={tag}
          src={src}
          alt=""
          className="size-[13px]"
          kindClassName={{ line: 'text-white', image: 'brightness-0 invert' }}
        />
      )}
    </span>
  )
}

// Fades only when the name really overflows its 64 px; a short one would otherwise look cut.
function BadgeText({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const overflows = useOverflows(ref, [name])
  return (
    <span ref={ref} className={cn('min-w-0 max-w-16 overflow-hidden whitespace-nowrap', overflows && FADE)}>
      {name}
    </span>
  )
}
