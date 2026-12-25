// Who sees the category and what the user may do in it, as text for its page's head and its row in „Kategorien“ (#878).
import { isOwnCategory } from '../../api/views'
import { useForeignStanding, useOwnStanding } from './sharedCategory'
import type { UserCategory } from '../../api/protocol'

export function CategoryStanding({ category }: { category: UserCategory }) {
  return isOwnCategory(category) ? <OwnStanding category={category} /> : <ForeignStanding category={category} />
}

function OwnStanding({ category }: { category: UserCategory }) {
  return <>{useOwnStanding(category)}</>
}

export function ForeignStanding({ category }: { category: UserCategory }) {
  return <>{useForeignStanding(category)}</>
}
