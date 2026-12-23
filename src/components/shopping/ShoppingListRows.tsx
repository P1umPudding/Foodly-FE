// The user's lists as links: the side column on the desktop, the „Einkaufslisten“ sheet on the phone.
import { Link } from 'react-router'
import { cn } from '@postxl/ui-components'
import type { Group, ShoppingListId, ShoppingListSummary } from '../../api/protocol'
import { FOCUS_RING } from '../focusRing'
import { GroupMark } from '../planner/GroupMark'

export function ShoppingListRows({
  lists,
  groups,
  current,
  onSelect,
}: {
  lists: ShoppingListSummary[]
  groups: Group[]
  current: ShoppingListId | null
  onSelect?: () => void
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {lists.map((list) => (
        <li key={list.id}>
          <Link
            to={`/shopping/${list.id}`}
            aria-current={list.id === current ? 'page' : undefined}
            onClick={onSelect}
            className={cn(
              FOCUS_RING,
              'flex min-h-10 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted touch:min-h-11',
              list.id === current && 'bg-muted font-medium',
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{list.name}</span>
              {list.groupId !== null && <GroupMark asText name={groups.find((g) => g.id === list.groupId)?.name} />}
            </span>
            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              {list.openCount} offen
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
