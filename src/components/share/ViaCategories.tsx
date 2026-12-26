// „Über Kategorien“ in the recipe's share dialog (#880), for its owner and editors: the shared categories that pass the
// recipe on. The server names the people behind them, not the category, so there is nothing to open or remove here.
import { Folder } from 'lucide-react'
import { Button, cn } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { RecipeCategoryAccess, RecipeId, UserId } from '../../api/protocol'
import { useUsersSettled } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { ROLE_LABEL } from '../people/PeoplePicker'
import { ROW_DIVIDER } from '../rowDivider'

export function ViaCategories({ recipeId, owner, me }: { recipeId: RecipeId; owner: UserId; me: UserId | null }) {
  const { status, data, reload } = useRequest(() => foodly.recipeAccess(recipeId), [recipeId])
  const rows = data ?? []
  const { users, settled } = useUsersSettled(rows.flatMap((r) => [r.ownerId, r.addedBy]))
  const known = (id: UserId) => users.find((u) => u.id === id)?.name
  const nameOf = (id: UserId) => known(id) ?? 'einer unbekannten Person'

  if (status === 'error')
    return (
      <div className="flex flex-wrap items-center gap-x-2 px-1">
        <p className="text-sm text-muted-foreground">Ob es über Kategorien geteilt ist, ließ sich nicht laden.</p>
        <Button type="button" variant="ghost" size="sm" onClick={reload}>
          Erneut versuchen
        </Button>
      </div>
    )
  // Most recipes have none, so nothing is announced while it loads.
  if (rows.length === 0 || !settled) return null

  const meta = (r: RecipeCategoryAccess) =>
    [
      r.addedBy !== r.ownerId && `hinzugefügt von ${r.addedBy === me ? 'dir' : nameOf(r.addedBy)}`,
      `${r.personCount} ${r.personCount === 1 ? 'Person' : 'Personen'}`,
    ]
      .filter(Boolean)
      .join(', ')

  const howToEnd = (r: RecipeCategoryAccess) => {
    if (r.ownerId === me || r.addedBy === me)
      return 'Beenden kannst du das, indem du das Rezept aus der Kategorie nimmst.'
    // Nobody can take the recipe from its owner.
    if (r.addedBy === owner) {
      const recipeOwner = known(owner) ?? 'der Besitzer des Rezepts'
      return r.ownerId === owner
        ? `Beenden kann das nur ${recipeOwner}.`
        : `Beenden können das nur ${recipeOwner} und ${known(r.ownerId) ?? 'der Besitzer der Kategorie'}.`
    }
    return `Beenden kannst du das, indem du ${nameOf(r.addedBy)} den Zugriff nimmst.`
  }

  return (
    <section className="space-y-1">
      <h3 className="px-1 text-xs font-semibold text-muted-foreground">Über Kategorien</h3>
      <ul>
        {rows.map((r, i) => (
          <li key={i} className={cn('flex items-start gap-2 px-1 py-1.5', ROW_DIVIDER)}>
            {/* Grey like a group's: a colour would be that of a category the user may not know. */}
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
              <Folder className="size-4 text-muted-foreground" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">
                {r.ownerId === me ? 'Deine Kategorie' : `Kategorie von ${nameOf(r.ownerId)}`}
              </span>
              <span className="text-xs text-muted-foreground">{meta(r)}</span>
              <span className="text-xs text-muted-foreground">{howToEnd(r)}</span>
            </span>
            <span className="shrink-0 text-sm text-muted-foreground">{ROLE_LABEL[r.role]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
