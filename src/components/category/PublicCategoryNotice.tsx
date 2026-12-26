// What to know about a category's public links (#882): before the first one, that editors' recipes show, too; then how many
// recipes don't, because whoever added them may not share them publicly.
import { foodly } from '../../api'
import type { PublicLink, UserCategoryId } from '../../api/protocol'
import { useRequest } from '../../hooks/useRequest'

const EDITORS_TOO = 'Auch Rezepte, die Bearbeiter hinzufügen, sind darüber sichtbar.'

// Only what a link shows tells which recipes are missing. Both sides are read now: the catalog's list may be older, and
// what an editor took out since would count as hidden.
async function countHidden(id: UserCategoryId, token: string): Promise<number> {
  const [shown, categories] = await Promise.all([foodly.publicCategory(token), foodly.listCategories()])
  const ids = new Set(shown.recipes.map((r) => r.id))
  return (categories.find((c) => c.id === id)?.recipes ?? []).filter((r) => !ids.has(r)).length
}

export function PublicCategoryNotice({ id, links }: { id: UserCategoryId; links: PublicLink[] }) {
  // All links show the same. The oldest stays when another is made, so the sentence does, too. If it can't be read,
  // nothing is said.
  const token = links[links.length - 1]?.token
  const { data: hidden } = useRequest(() => (token ? countHidden(id, token) : Promise.resolve(0)), [id, token])
  if (token && !hidden) return null
  return (
    <p className="text-sm text-muted-foreground">
      {!token
        ? EDITORS_TOO
        : hidden === 1
          ? '1 Rezept ist nicht dabei, weil es nicht öffentlich geteilt werden darf.'
          : `${hidden} Rezepte sind nicht dabei, weil sie nicht öffentlich geteilt werden dürfen.`}
    </p>
  )
}
