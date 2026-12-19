import { useTags } from '../../catalog/CatalogProvider'
import { TagChip } from './TagChip'
import type { TagId } from '../../api/protocol'
import { tagName } from '../../api/tags'
import { listTag } from './listTags'

// recipe.tags are ids; a chip reads by the tag's name, never a variant's symbol ref (#766). On the recipe page every
// tag reads as a chip with its name (designer review 13.11.). The lists show symbols instead since Kolja's decision of
// 16.12.2026 (#686, ListTags.tsx).
export function TagChips({
  tags,
  max,
  align = 'start',
  nowrap = false,
}: {
  tags: TagId[]
  max?: number
  align?: 'start' | 'end'
  nowrap?: boolean
}) {
  const { byId } = useTags()
  if (tags.length === 0) return null
  return (
    <div
      className={`flex items-center gap-1 ${nowrap ? 'flex-nowrap' : 'flex-wrap'} ${align === 'end' ? 'justify-end' : ''}`}
    >
      {tags.slice(0, max).map((t) => (
        <TagChip key={t} name={tagName(listTag(t, byId))} tag={listTag(t, byId)} capped={max !== undefined} />
      ))}
    </div>
  )
}
