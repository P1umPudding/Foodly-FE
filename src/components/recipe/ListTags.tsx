// The two tag layouts of the recipe rows (#686). `ListTagGroup`: the picked tags (pickListTags) as a group next to the
// access indicator, used by the compact rows and by the detailed rows from 1024 px. `ListTagRow`: every tag on its
// own line under a detailed row's meta below 1024 px. Both never wrap; what doesn't fit fades out on the right.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { cn } from '@postxl/ui-components'
import { useTags } from '../../catalog/CatalogProvider'
import type { TagId } from '../../api/protocol'
import { ListTagChip, MoreTags, TextChip } from './ListTagChip'
import { listTag, pickListTags } from './listTags'
import { tagName } from '../../api/tags'

const FADE = '[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]'

// Measured, so only a line that really overflows fades (like CompactName's tooltip).
export function useOverflows(ref: RefObject<HTMLElement | null>, deps: unknown[]): boolean {
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setOverflows(el.scrollWidth > el.clientWidth + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's deps say when the content changed
  }, deps)
  return overflows
}

export function ListTagRow({ tags, className }: { tags: TagId[]; className?: string }) {
  const { byId } = useTags()
  const ref = useRef<HTMLDivElement>(null)
  // byId too: the catalog arriving late or a failed icon turning into a wider name changes the content, not the box.
  const overflows = useOverflows(ref, [tags, byId])
  if (tags.length === 0) return null
  return (
    <div
      ref={ref}
      data-testid="recipe-tags-row"
      data-overflow={overflows || undefined}
      className={cn('mt-1 flex flex-nowrap items-center gap-[3px] overflow-hidden', overflows && FADE, className)}
    >
      {tags.map((t) => (
        <ListTagChip key={t} id={t} tag={byId[t]} />
      ))}
    </div>
  )
}

// `spread`: the chips become items of the surrounding flex row (display: contents), so only the text chip gives way
// before the row's name while squares and „+n“ keep their size (#686). The row's own gap is taken back to 3 px.
export function ListTagGroup({
  tags,
  spread = false,
  className,
}: {
  tags: TagId[]
  spread?: boolean
  className?: string
}) {
  const { byId } = useTags()
  const { icons, text, more } = pickListTags(tags, byId)
  if (icons.length === 0 && text === null) return null
  return (
    <span
      data-testid="recipe-tags"
      className={cn(spread ? 'contents [&>*+*]:-ml-[9px]' : 'flex shrink-0 items-center gap-[3px]', className)}
    >
      {icons.map((t) => (
        <ListTagChip key={t} id={t} tag={byId[t]} />
      ))}
      {text !== null && <ShrinkingText name={tagName(listTag(text, byId))} />}
      {more > 0 && <MoreTags count={more} />}
    </span>
  )
}

// The text chip gives way before the recipe name (#686): at most 64 px, and its huge shrink weight lets it shrink down
// to a few letters (min-w-7) before the name loses anything. Its padding sits inside, so the box can get narrower than
// the padded chip; it fades out on the right instead of „…“.
function ShrinkingText({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const overflows = useOverflows(ref, [name])
  return (
    <span
      ref={ref}
      className={cn('inline-flex min-w-7 max-w-16 shrink-[10000] overflow-hidden rounded-sm', overflows && FADE)}
    >
      <TextChip name={name} />
    </span>
  )
}
