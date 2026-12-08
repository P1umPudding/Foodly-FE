// "Gruppen": the groups I'm in, under "Geteilt mit dir". Groups exist only in mock mode (no backend yet, #13); on
// REST the tile is a "coming soon" placeholder that doesn't report to the section registry, so it doesn't keep
// "Noch nichts zu sehen" away.
import { useId } from 'react'
import { Link } from 'react-router'
import { Card } from '@postxl/ui-components'
import { foodly, groupsSupported } from '../../api'
import type { Group } from '../../api/protocol'
import { groupMemberIds } from '../../api/views'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { ROW_DIVIDER } from '../rowDivider'
import { SectionHeader } from '../SectionHeader'
import { Skeleton } from '../Skeleton'
import { HomeSection } from './HomeSection'
import { userErrorText } from '../../lib/errorMessage'

const SKELETON_ROWS = 2
const TITLE = 'Gruppen'

const memberCount = (n: number) => `${n} ${n === 1 ? 'Mitglied' : 'Mitglieder'}`
const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, 'de')

function GroupsTile() {
  const userId = useCurrentUserId()
  const { status, data, error, reload } = useRequest(() => foodly.listGroups(), [userId])
  const groups = data ? [...data].sort(byName) : []
  const state = status === 'ready' && groups.length === 0 ? 'empty' : status

  return (
    <HomeSection
      title={TITLE}
      state={state}
      onRetry={reload}
      errorMessage={userErrorText(error)}
      skeleton={
        <Card data-testid="groups-skeleton" className="p-1">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <div key={i} className={`${ROW_DIVIDER} px-3 py-2.5`}>
              <div className="flex h-lh items-center">
                <Skeleton className="h-3 w-[50%] rounded-sm" />
              </div>
              <div className="mt-0.5 flex h-lh items-center text-sm">
                <Skeleton className="h-2.5 w-[30%] rounded-sm" />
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
                className="block rounded-sm px-3 py-2.5 outline-none transition-colors hover:bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="block truncate font-medium">{g.name}</span>
                <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                  {memberCount(groupMemberIds(g).length)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </HomeSection>
  )
}

// A <section> on purpose: Home's grid hides itself when it holds no section, and this hint should stay visible.
function GroupsComingSoon() {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <SectionHeader id={headingId} title={TITLE} />
      <Card className="px-4 py-3 text-sm text-muted-foreground">Gruppen kommen bald.</Card>
    </section>
  )
}

// Chosen once: the mode is fixed at build time, and each variant keeps its hooks unconditional.
export const Groups = groupsSupported ? GroupsTile : GroupsComingSoon
