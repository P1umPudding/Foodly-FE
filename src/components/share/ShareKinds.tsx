// The three ways to share in „Teilen“, for recipes (#874) and categories (#882): people and groups, saved with
// „Speichern“, and invite links and public links, saved at once.
import { useState, type ReactNode } from 'react'
import { foodly } from '../../api'
import type { PublicLink, ShareTarget } from '../../api/protocol'
import { Segment } from '../list/Segment'
import { InviteLinks, isOpenInvite } from './InviteLinks'
import { PublicLinks } from './PublicLinks'
import { useLinks } from './useLinks'

const OPEN_INVITES = 'Es gibt noch aktive Einladungslinks.'
const INVITES_UNKNOWN = 'Ob es noch aktive Einladungslinks gibt, ließ sich nicht prüfen.'

type Kind = 'people' | 'invite' | 'public'
const KINDS: { value: Kind; label: string }[] = [
  { value: 'people', label: 'Personen und Gruppen' },
  { value: 'invite', label: 'Einladungslink' },
  { value: 'public', label: 'Öffentlicher Link' },
]

// `mayLink` false: the user may not see the links, so they are not asked for.
export function useShareKinds(target: ShareTarget, mayLink = true) {
  const [kind, setKind] = useState<Kind>('people')
  // Public links are asked for once they are looked at. A section stays mounted then, so switching drops nothing.
  const [publicSeen, setPublicSeen] = useState(false)
  const [creatingInvite, setCreatingInvite] = useState(false)
  const [creatingPublic, setCreatingPublic] = useState(false)
  const invites = useLinks(() => foodly.invites.list(target), [target.kind, target.id], mayLink)
  const show = (next: Kind) => {
    setKind(next)
    if (next === 'public') setPublicSeen(true)
  }
  return {
    target,
    kind,
    show,
    publicSeen,
    invites,
    creatingLink: creatingInvite || creatingPublic,
    setCreatingInvite,
    setCreatingPublic,
  }
}

export function ShareKinds({
  kinds,
  enabled,
  title,
  locked,
  takesOut,
  publicNotice,
  onPublicChanged,
  children,
}: {
  kinds: ReturnType<typeof useShareKinds>
  // false: only people and groups.
  enabled: boolean
  title: string
  // The dialog is saving.
  locked: boolean
  // Someone is being taken out, who could come back through an invite link.
  takesOut: boolean
  publicNotice?: (links: PublicLink[]) => ReactNode
  onPublicChanged?: () => void
  // People and groups.
  children: ReactNode
}) {
  const { target, invites } = kinds
  const shown = enabled ? kinds.kind : 'people'
  return (
    <>
      {enabled && (
        <Segment
          aria-label="Art des Teilens"
          value={kinds.kind}
          onChange={kinds.show}
          options={KINDS}
          withLabels
          full
          // Two lines on the phone, where three labels don't fit side by side.
          itemClassName="h-auto min-h-8 min-w-0 self-stretch py-1 leading-tight sm:flex-auto phone:whitespace-normal touch:min-h-10 phone:text-xs"
        />
      )}
      <div hidden={shown !== 'people'} className="flex flex-col gap-4">
        {children}
      </div>
      {enabled && (
        <div hidden={shown !== 'invite'}>
          <InviteLinks
            target={target}
            title={title}
            links={invites}
            onPendingChange={kinds.setCreatingInvite}
            locked={locked}
          />
        </div>
      )}
      {enabled && kinds.publicSeen && (
        <div hidden={shown !== 'public'}>
          <PublicLinks
            target={target}
            title={title}
            notice={publicNotice}
            onChanged={onPublicChanged}
            onPendingChange={kinds.setCreatingPublic}
            locked={locked}
          />
        </div>
      )}
      {enabled && takesOut && (invites.status === 'error' || invites.list.some(isOpenInvite)) && (
        <p role="status" className="text-sm text-muted-foreground">
          {invites.status === 'error' ? INVITES_UNKNOWN : OPEN_INVITES}
        </p>
      )}
    </>
  )
}
