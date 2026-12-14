// "Gruppen": the groups I own or am a member of, under "Geteilt mit dir" (#481). „Neue Gruppe“ opens the group
// dialog and leads to the new group's page. Empty, the section stays and offers the first group. „Alle Gruppen“
// leads to /groups, where they are managed (#495).
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Plus, Users } from 'lucide-react'
import { Button } from '@postxl/ui-components'
import { foodly } from '../../api'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { EmptyState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { GroupEditDialog } from '../group/GroupEditDialog'
import { GroupRow, GroupRows, GroupRowsSkeleton, byGroupName } from '../group/GroupRows'
import { HomeSection } from './HomeSection'
import { userErrorText } from '../../lib/errorMessage'

const TITLE = 'Gruppen'

export function Groups() {
  const userId = useCurrentUserId()
  const navigate = useNavigate()
  const { status, data, error, reload } = useRequest(() => foodly.listGroups(), [userId])
  const groups = data ? [...data].sort(byGroupName) : []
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
        link={{ label: 'Alle Gruppen', to: '/groups' }}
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
        skeleton={<GroupRowsSkeleton testId="groups-skeleton" />}
      >
        <GroupRows label="Meine Gruppen">
          {groups.map((g) => (
            <GroupRow key={g.id} group={g} me={userId} />
          ))}
        </GroupRows>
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
