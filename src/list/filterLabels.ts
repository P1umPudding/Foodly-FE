import type { ListState, RoleFilter, CollabFilter } from './state'
import { UNCATEGORIZED_ID } from './filter'
import type { Ingredient, Tag, UserCategory } from '../api/protocol'
import { findTag, tagName } from '../api/tags'
import { isOwnCategory } from '../api/views'

// Same words as the Zugriff popover (components/list/filters/AccessFilter.tsx).
const ROLE_LABELS: Record<Exclude<RoleFilter, 'any'>, string> = {
  owner: 'Besitzer',
  editor: 'Bearbeiter',
  viewer: 'Betrachter',
}
const COLLAB_LABELS: Record<Exclude<CollabFilter, 'any'>, string> = {
  private: 'Privat',
  shared: 'Geteilt',
  collaborative: 'Kollaborativ',
}

// Tags read by their name (#766). `tags` only when the tag list loaded successfully (online, not empty): a selected id
// it doesn't know then shows no label but stays in the filter; otherwise every id shows by the name in it.
export type FilterCatalogs = { categories: UserCategory[]; ingredients: Ingredient[]; tags?: Tag[] }

// First name (in state order, i.e. as picked) and how many more are selected. Kept apart so the button
// can truncate the name without ever cutting off the "+n".
export type FilterValue = { first: string; more: number }

// Value per filter-bar button, null while the filter is inactive.
export type FilterLabels = {
  category: FilterValue | null
  tags: FilterValue | null
  ingredients: FilterValue | null
  duration: FilterValue | null
  access: FilterValue | null
}

function firstPlus(names: string[]): FilterValue | null {
  return names.length === 0 ? null : { first: names[0], more: names.length - 1 }
}

// The category the button names, when it is someone else's and another one has the same name (#878): then the button
// adds its owner's.
export function ambiguousCategory(state: ListState, categories: UserCategory[]): UserCategory | null {
  const first = categories.find((c) => c.id === state.categories[0])
  if (!first || isOwnCategory(first)) return null
  return categories.some((other) => other.id !== first.id && other.name === first.name) ? first : null
}

export function filterLabels(state: ListState, { categories, ingredients, tags }: FilterCatalogs): FilterLabels {
  const catName = (id: number) =>
    id === UNCATEGORIZED_ID ? 'Ohne Kategorie' : (categories.find((c) => c.id === id)?.name ?? `#${id}`)
  const ingName = (id: number) => ingredients.find((i) => i.id === id)?.name ?? `#${id}`
  // Matched like every tag id, case-insensitively (a `?tag=vegan` finds „Vegan“).
  const tagNames = state.tags.flatMap((id) => {
    const tag = tags ? findTag(tags, id) : { id }
    return tag ? [tagName(tag)] : []
  })
  const access = [
    state.role !== 'any' ? ROLE_LABELS[state.role] : null,
    state.collab !== 'any' ? COLLAB_LABELS[state.collab] : null,
  ].filter((part) => part !== null)

  return {
    category: firstPlus(state.categories.map(catName)),
    tags: firstPlus(tagNames),
    ingredients: firstPlus(state.ingredients.map(ingName)),
    duration: state.durationMax === null ? null : { first: `≤ ${state.durationMax} min`, more: 0 },
    access: access.length > 0 ? { first: access.join(' · '), more: 0 } : null,
  }
}
