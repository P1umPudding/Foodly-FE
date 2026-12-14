// "Gruppen": the groups I own or am a member of, under "Geteilt mit dir" (#481). „Neue Gruppe“ opens the group
// dialog and leads to the new group's page. Empty, the section stays and offers the first group.
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Plus, Users } from 'lucide-react'
import { Button, Card } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Group } from '../../api/protocol'
import { groupMemberIds } from '../../api/views'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { ROW_DIVIDER } from '../rowDivider'
import { Skeleton } from '../Skeleton'
import { EmptyState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { GroupEditDialog } from '../group/GroupEditDialog'
import { HomeSection } from './HomeSection'
import { userErrorText } from '../../lib/errorMessage'

const SKELETON_ROWS = 2
const TITLE = 'Gruppen'

export const memberCount = (n: number) => `${n} ${n === 1 ? 'Mitglied' : 'Mitglieder'}`
const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, 'de') || a.id - b.id

export function Groups() {
  const userId = useCurrentUserId()
  const navigate = useNavigate()
  const { status, data, error, reload } = useRequest(() => foodly.listGroups(), [userId])
  const groups = data ? [...data].sort(byName) : []
  const state = status === 'ready' && groups.length === 0 ? 'empty' : status

  // `key` is new per opening, so the dialog starts empty every time.
  const [dialog, setDialog] = useState<{ open: boolean; key: number } | null>(null)
  const openings = useRef(0)
  const opener = useRef<HTMLElement | null>(null)
  const created = useRef(false)
  const openDialog = (from: HTMLElement) => {
    opener.current = from
    created.current = false
    setDialog({ open: true, key: ++openings.current })
  }

  const newGroupAction = (
    <TriggerButton variant="ghost" size="sm" className="gap-1.5" onClick={(e) => openDialog(e.currentTarget)}>
      <Plus aria-hidden className="size-4" />
      Neue Gruppe
    </TriggerButton>
  )

  return (
    <>
      <HomeSection
        title={TITLE}
        state={state}
        onRetry={reload}
        errorMessage={userErrorText(error)}
        action={newGroupAction}
        empty={
          <EmptyState
            icon={Users}
            title="Noch keine Gruppen"
            description="Mit einer Gruppe teilst du Rezepte mit mehreren Leuten auf einmal."
            action={
              <Button variant="outline" size="sm" onClick={(e) => openDialog(e.currentTarget)}>
                Neue Gruppe
              </Button>
            }
          />
        }
        skeleton={
          <Card data-testid="groups-skeleton" className="p-1">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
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
        }
      >
        <Card className="p-1">
          <ul aria-label="Meine Gruppen">
            {groups.map((g) => (
              <li key={g.id} className={ROW_DIVIDER}>
                <Link
                  to={`/groups/${g.id}`}
                  className="flex items-center gap-3 rounded-sm px-3 py-2.5 outline-none transition-colors hover:bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {/* Grey, never a colour: groups aren't categories (design note #480). */}
                  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
                    <Users className="size-4 text-muted-foreground" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{g.name}</span>
                    <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                      {memberCount(groupMemberIds(g).length)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </HomeSection>
      {dialog && userId !== null && (
        <GroupEditDialog
          key={dialog.key}
          open={dialog.open}
          onClose={() => setDialog((d) => (d ? { ...d, open: false } : d))}
          group={null}
          me={userId}
          onSaved={(group) => {
            created.current = true
            void navigate(`/groups/${group.id}`)
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // After creating, the page changes; focus only returns on a cancel.
            if (!created.current) opener.current?.focus()
          }}
        />
      )}
    </>
  )
}
