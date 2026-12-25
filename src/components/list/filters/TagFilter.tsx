import { useState } from 'react'
import { normalizeText } from '../../../list/search'
import type { ListState } from '../../../list/state'
import type { Tag } from '../../../api/protocol'
import { hasTagSymbol, tagIconRef, tagName } from '../../../api/tags'
import { SearchInput } from '../SearchInput'
import { TagIcon } from '../../TagText'
import { FilterCheckRow, FilterHint, NoMatches } from './FilterCheckRow'
import { selectedThenCapped, useOrderAtOpen } from './optionOrder'
import { toggle } from './toggle'

const MAX_TAGS = 40

// Multi-select (AND). No match counts: the list is filtered server-side and loads page by page. Every variant of a tag
// is its own option, with its symbol and name, and filters exactly its id (#774, spec Flow D). Sorted by name, so
// variants of one name stand together: the one without a symbol first, then by ref.
const byNameThenVariant = (a: Tag, b: Tag) =>
  tagName(a).localeCompare(tagName(b), 'de') ||
  (tagIconRef(a) ?? '').localeCompare(tagIconRef(b) ?? '') ||
  a.id.localeCompare(b.id)

export function TagFilter({
  tags,
  selected,
  set,
}: {
  tags: Tag[]
  selected: string[]
  set: (patch: Partial<ListState>) => void
}) {
  const [query, setQuery] = useState('')
  const q = normalizeText(query.trim())
  const ordered = useOrderAtOpen([...tags].sort(byNameThenVariant), (t) => t.id)
  // The search narrows selected items too (as before); they stay on top among the matches.
  // Shown and searched is the name, never a variant's symbol ref (#766).
  const matches = q === '' ? ordered : ordered.filter((t) => normalizeText(tagName(t)).includes(q))
  const rows = selectedThenCapped(matches, (t) => selected.includes(t.id), q === '' ? MAX_TAGS : null)
  return (
    <div className="flex flex-col">
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Tag suchen"
        className="mb-1.5 phone:sticky phone:top-0 phone:z-10 phone:bg-background"
      />
      {rows.length === 0 ? (
        <NoMatches />
      ) : (
        <div className="flex max-h-[264px] flex-col overflow-y-auto phone:max-h-none phone:overflow-y-visible">
          {rows.map((t) => (
            <FilterCheckRow
              key={t.id}
              look="filter"
              checked={selected.includes(t.id)}
              onToggle={() => set({ tags: toggle(selected, t.id) })}
            >
              {hasTagSymbol(t) && <TagIcon tag={t} alt="" size="xs" />}
              <span className="truncate">{tagName(t)}</span>
            </FilterCheckRow>
          ))}
        </div>
      )}
      <FilterHint>Mehrere = Rezept hat alle.</FilterHint>
    </div>
  )
}
