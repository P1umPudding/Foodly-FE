// One group: a placeholder page (#347) with its name and members. Groups exist only in mock mode (no backend yet,
// #13); on REST every group is unknown. The group's recipes follow once sharing with groups is designed (plan.md).
import { useParams } from 'react-router'
import { Card } from '@postxl/ui-components'
import { Users } from 'lucide-react'
import { foodly, groupsSupported } from '../api'
import type { UserId } from '../api/protocol'
import { groupMemberIds } from '../api/views'
import { useCurrentUserId, useUserLookup } from '../catalog/CatalogProvider'
import { PageTitle } from '../components/PageTitle'
import { ROW_DIVIDER } from '../components/rowDivider'
import { SectionHeader } from '../components/SectionHeader'
import { Page } from '../components/shell/Page'
import { parseNumericId } from '../components/shell/nav'
import { Skeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useRequest } from '../hooks/useRequest'
import { NotFound } from './NotFound'
import { userErrorText } from '../lib/errorMessage'

function GroupPageSkeleton() {
  return (
    <div data-testid="group-skeleton" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-[40%] rounded-sm" />
      <Skeleton className="h-24 w-full rounded-md" />
    </div>
  )
}

function MockGroupPage() {
  const { id: idParam } = useParams()
  const id = parseNumericId(idParam)
  const userId = useCurrentUserId()
  const {
    status,
    data: group,
    error,
    reload,
  } = useRequest(() => (id === null ? Promise.resolve(null) : foodly.getGroup(id)), [id, userId])

  if (status === 'ready' && !group) return <NotFound />
  return (
    <Page className="flex flex-col gap-6 pb-10 phone:pb-24">
      {status === 'loading' && <GroupPageSkeleton />}
      {status === 'error' && (
        <>
          <PageTitle>Gruppe</PageTitle>
          <ErrorState title="Gruppe konnte nicht geladen werden" description={userErrorText(error)} onRetry={reload} />
        </>
      )}
      {status === 'ready' && group && (
        <>
          <PageTitle>{group.name}</PageTitle>
          <section aria-labelledby="group-members" className="flex flex-col gap-3">
            <SectionHeader id="group-members" title="Mitglieder" />
            <Card className="p-1">
              <ul aria-labelledby="group-members">
                {groupMemberIds(group).map((member) => (
                  <MemberRow key={member} id={member} isOwner={member === group.owner} />
                ))}
              </ul>
            </Card>
          </section>
          <EmptyState icon={Users} title="Rezepte der Gruppe folgen" compact />
        </>
      )}
    </Page>
  )
}

function MemberRow({ id, isOwner }: { id: UserId; isOwner: boolean }) {
  const { user, unknown } = useUserLookup(id)
  return (
    <li className={`${ROW_DIVIDER} flex items-center justify-between gap-3 px-3 py-2.5`}>
      {/* While the name loads the line is reserved, so the row doesn't grow when it arrives. */}
      {user || unknown ? (
        <span className="truncate">{user?.name ?? 'Unbekannt'}</span>
      ) : (
        <span data-testid="member-loading" className="flex h-lh flex-1 items-center">
          <Skeleton className="h-3 w-[40%] rounded-sm" />
        </span>
      )}
      {isOwner && <span className="text-sm text-muted-foreground">Gründer:in</span>}
    </li>
  )
}

// REST has no groups, so every /groups/:id is unknown there.
export const GroupPage = groupsSupported ? MockGroupPage : NotFound
