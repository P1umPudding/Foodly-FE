// Which tags a recipe list shows in its narrow places (Kolja, 16.12.2026, #686): symbols first, as the tag's own icon
// says more in less room than its name. Reused by the tile badge (#691).
import type { Tag, TagId } from '../../api/protocol'
import { hasTagSymbol } from '../../api/tags'

export type ListTags = { icons: TagId[]; text: TagId | null; more: number }

// The catalog's entry, else the id alone: a variant's ref says it has a symbol even before the catalog knows it (#765).
export const listTag = (id: TagId, byId: Record<TagId, Tag>): Tag => byId[id] ?? { id, svg: null }
export const hasSymbol = (tag: Tag): boolean => hasTagSymbol(tag)

// With symbol tags: all three if there are exactly three, else up to two; the rest, text tags included, count as
// „+n“. Without: the first tag as text, the rest as „+n“. Order as in recipe.tags.
export function pickListTags(tags: TagId[], byId: Record<TagId, Tag>): ListTags {
  const icons = tags.filter((t) => hasSymbol(listTag(t, byId)))
  if (icons.length > 0) {
    const shown = icons.length === 3 ? icons : icons.slice(0, 2)
    return { icons: shown, text: null, more: tags.length - shown.length }
  }
  if (tags.length === 0) return { icons: [], text: null, more: 0 }
  return { icons: [], text: tags[0], more: tags.length - 1 }
}
