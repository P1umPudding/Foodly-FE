// „Sehen dann auch: Anna, Familie“ (#885): who else gets to see a recipe put into this category. Nothing for a category
// that only the user sees.
import { foodly } from '../../api'
import { useCurrentUserId, useUsersSettled } from '../../catalog/CatalogProvider'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import type { UserCategory } from '../../api/protocol'

const MAX_NAMES = 5

export const hasAudience = (category: UserCategory): boolean => Boolean(category.shared || category.hasPublicLink)

export function CategoryAudience({ category }: { category: UserCategory }) {
  if (!hasAudience(category)) return null
  return category.shared ? <SharedAudience category={category} /> : <>Sehen dann auch: alle mit dem öffentlichen Link</>
}

function SharedAudience({ category }: { category: UserCategory }) {
  const me = useCurrentUserId()
  const offline = useOffline()
  const { data, status } = useRequest(
    () => (offline ? Promise.resolve(null) : foodly.getCategoryMembers(category.id)),
    [offline, category.id],
  )
  const people = data ? [data.owner, ...data.members.map((m) => m.userId)].filter((id) => id !== me) : []
  const { users, settled } = useUsersSettled(people)
  const publicly = category.hasPublicLink ? ' und alle mit dem öffentlichen Link' : ''
  if (status === 'loading' || !settled) return <>Sehen dann auch: …</>

  const names = [...users.map((u) => u.name), ...(data?.groups ?? []).map((g) => g.name)]
  const shown = names.slice(0, MAX_NAMES)
  // Also people whose name is unknown.
  const more = people.length + (data?.groups.length ?? 0) - shown.length
  // Offline, or the request failed: who it is stays open, that others see it doesn't.
  const who = shown.length === 0 ? 'alle in der Kategorie' : shown.join(', ') + (more > 0 ? ` und ${more} weitere` : '')
  return (
    <>
      Sehen dann auch: {who}
      {publicly}
    </>
  )
}
