// What a category says about itself besides its name (#878): whose it is, what the user may do, who else sees it.
import { foodly } from '../../api'
import { useUser } from '../../catalog/CatalogProvider'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import type { CategoryMembers, UserCategory } from '../../api/protocol'

// For someone else's category: „von Anna“, or „mit dir geteilt“ until the name is there.
export function useCategoryOwner(category: UserCategory): string {
  const owner = useUser(category.user)
  return owner ? `von ${owner.name}` : 'mit dir geteilt'
}

export function useForeignStanding(category: UserCategory): string {
  return `${useCategoryOwner(category)}, du kannst ${category.myRole === 'editor' ? 'bearbeiten' : 'ansehen'}`
}

const count = (n: number, one: string, many: string) => (n === 0 ? null : `${n} ${n === 1 ? one : many}`)

function sharedWith({ members, groups }: CategoryMembers): string {
  const parts = [count(members.length, 'Person', 'Personen'), count(groups.length, 'Gruppe', 'Gruppen')]
  const text = parts.filter((part) => part !== null).join(' und ')
  // The catalog said shared, the newer answer says nobody is left.
  return text === '' ? 'nur für dich sichtbar' : `geteilt mit ${text}`
}

// For an own category: „nur für dich sichtbar“ or „geteilt mit 3 Personen und 1 Gruppe“.
export function useOwnStanding(category: UserCategory): string {
  const offline = useOffline()
  const ask = Boolean(category.shared) && !offline
  // Who it is shared with isn't in the catalog. While unknown (loading, offline, failed) it is just „geteilt“.
  const members = useRequest(
    () => (ask ? foodly.getCategoryMembers(category.id) : Promise.resolve(null)),
    [ask, category.id],
  )
  if (!category.shared) return 'nur für dich sichtbar'
  return members.data ? sharedWith(members.data) : 'geteilt'
}
