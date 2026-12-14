// The group rows shared by the start page's „Gruppen“ section and the /groups page (#495): name, member count and
// who owns it, linking to the group's page; the page adds the owner's actions at the row's end.
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Card, cn } from '@postxl/ui-components'
import { Users } from 'lucide-react'
import type { Group, UserId } from '../../api/protocol'
import { groupMemberIds } from '../../api/views'
import { useUserLookup } from '../../catalog/CatalogProvider'
import { ROW_DIVIDER } from '../rowDivider'
import { Skeleton } from '../Skeleton'

export const memberCount = (n: number) => `${n} ${n === 1 ? 'Mitglied' : 'Mitglieder'}`
export const byGroupName = (a: Group, b: Group) => a.name.localeCompare(b.name, 'de') || a.id - b.id

// The whole „Meine Gruppen“ column while the /groups route itself loads: heading, intro line, rows.
export function GroupsPageSkeleton() {
  return (
    <div className="flex max-w-[640px] flex-col gap-3">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-full" />
      <GroupRowsSkeleton rows={3} />
    </div>
  )
}

export function GroupRowsSkeleton({ rows = 2, testId }: { rows?: number; testId?: string }) {
  return (
    <Card data-testid={testId} className="gap-0 p-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`${ROW_DIVIDER} flex items-center gap-3 px-3 py-2.5`}>
          <Skeleton className="size-9 rounded-md" />
          <div className="flex-1">
            <div className="flex h-lh items-center">
              <Skeleton className="h-3 w-[50%] rounded-sm" />
            </div>
            <div className="mt-0.5 flex h-lh items-center text-sm">
              <Skeleton className="h-2.5 w-[30%] rounded-sm" />
            </div>
          </div>
        </div>
      ))}
    </Card>
  )
}

export function GroupRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card className="gap-0 p-1">
      <ul aria-label={label}>{children}</ul>
    </Card>
  )
}

export function GroupRow({ group, me, actions }: { group: Group; me: UserId | null; actions?: ReactNode }) {
  return (
    <li className={cn(ROW_DIVIDER, actions && 'flex items-center gap-1 pr-1')}>
      <Link
        to={`/groups/${group.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-sm px-3 py-2.5 outline-none transition-colors hover:bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {/* Grey, never a colour: groups aren't categories (design note #480). */}
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
          <Users className="size-4 text-muted-foreground" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{group.name}</span>
          <span className="mt-0.5 block truncate text-sm text-muted-foreground">
            {memberCount(groupMemberIds(group).length)}
            <OwnerNote owner={group.owner} me={me} />
          </span>
        </span>
      </Link>
      {actions}
    </li>
  )
}

// „von Anna“ only once the name is known: an id or a placeholder says nothing.
function OwnerNote({ owner, me }: { owner: UserId; me: UserId | null }) {
  const { user } = useUserLookup(owner)
  if (owner === me) return ' · von dir'
  return user ? ` · von ${user.name}` : null
}
