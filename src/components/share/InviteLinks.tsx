// „Einladungslink“ in the share dialog (#874), for owner and editors, of a category (#882) for the owner
// only: whoever accepts it becomes an editor or viewer.
import { useId, useState } from 'react'
import { Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { ShareInvite, ShareTarget } from '../../api/protocol'
import { inviteLink } from '../../lib/shareLink'
import { ROLE_LABEL } from '../people/PeoplePicker'
import { ExpiryField, expiresAt, NOT_FUTURE, useExpiry } from './expiry'
import { LinkSection, type LinkTexts } from './LinkSection'
import type { Links } from './useLinks'

const TEXTS: LinkTexts = {
  heading: 'Einladungslink',
  intro: 'Wer den Link öffnet und annimmt, bekommt die gewählte Rolle. Dafür braucht es ein Konto.',
  create: 'Link erstellen',
  created: 'Link erstellt',
  createFailed: 'Der Link konnte nicht erstellt werden. Bitte versuch es noch einmal.',
  tooMany: 'Mehr als 20 aktive Einladungslinks gehen nicht. Zieh zuerst einen zurück.',
  list: 'Aktive Einladungslinks',
  remove: 'Zurückziehen',
  removed: 'Link zurückgezogen',
  removeFailed: 'Zurückziehen hat nicht geklappt. Bitte versuch es noch einmal.',
  removeTitle: 'Link zurückziehen?',
  removeText: 'Mit diesem Link kann dann niemand mehr beitreten. Wer ihn schon angenommen hat, bleibt dabei.',
}

const ROLES: ShareInvite['role'][] = ['viewer', 'editor']
type Limit = 'none' | 'one' | 'own'
const LIMIT_LABEL: Record<Limit, string> = { none: 'Ohne', one: '1 Person', own: 'Eigene Zahl' }
const LIMITS: Limit[] = ['none', 'one', 'own']
const MAX_USES = 100
const BAD_LIMIT = `Gib eine Zahl von 1 bis ${MAX_USES} ein.`

const usesText = ({ uses, maxUses }: ShareInvite) =>
  maxUses === null ? `${uses} angenommen` : `${uses} von ${maxUses} angenommen`

// Someone could still come in through it.
export const isOpenInvite = ({ uses, maxUses }: ShareInvite) => maxUses === null || uses < maxUses

export function InviteLinks({
  target,
  title,
  links,
  onPendingChange,
  locked,
}: {
  target: ShareTarget
  title: string
  // Loaded by the dialog, which warns about active ones when someone is taken out.
  links: Links<ShareInvite>
  onPendingChange: (pending: boolean) => void
  locked: boolean
}) {
  const [role, setRole] = useState<ShareInvite['role']>('viewer')
  const [expiry, setExpiry] = useExpiry()
  const [limit, setLimit] = useState<Limit>('none')
  const [ownLimit, setOwnLimit] = useState('5')
  const roleId = useId()
  const limitId = useId()

  const create = () => {
    const until = expiresAt(expiry)
    if (until === 'past') return NOT_FUTURE
    const own = /^\d+$/.test(ownLimit.trim()) ? Number(ownLimit) : 0
    if (limit === 'own' && (own < 1 || own > MAX_USES)) return BAD_LIMIT
    const maxUses = limit === 'none' ? null : limit === 'one' ? 1 : own
    return foodly.invites.create(target, { role, expiresAt: until, maxUses })
  }

  return (
    <LinkSection
      target={target}
      title={title}
      texts={TEXTS}
      links={links}
      create={create}
      remove={(link) => foodly.invites.revoke(target, link.id)}
      urlOf={(link) => inviteLink(link.token)}
      detailsOf={(link) => ({ lead: ROLE_LABEL[link.role], sub: usesText(link) })}
      onPendingChange={onPendingChange}
      locked={locked}
      form={({ button, pending, clearError, createLink }) => (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={roleId}>Rolle</Label>
            <Select value={role} onValueChange={(r) => setRole(r as ShareInvite['role'])} disabled={pending}>
              <SelectTrigger id={roleId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ExpiryField
            value={expiry}
            onChange={(next) => {
              setExpiry(next)
              clearError()
            }}
            disabled={pending}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={limitId}>Begrenzung</Label>
            <div className="flex items-center gap-2">
              <Select
                value={limit}
                onValueChange={(l) => {
                  setLimit(l as Limit)
                  clearError()
                }}
                disabled={pending}
              >
                <SelectTrigger id={limitId} className="min-w-36 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIMITS.map((l) => (
                    <SelectItem key={l} value={l}>
                      {LIMIT_LABEL[l]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {limit === 'own' && (
                <Input
                  aria-label="Höchstens so viele Personen"
                  inputMode="numeric"
                  value={ownLimit}
                  // Not disabled: Enter in here creates the link, and the focus would be lost.
                  readOnly={pending}
                  onChange={(e) => {
                    setOwnLimit(e.target.value)
                    clearError()
                  }}
                  // Enter would submit the share dialog's form: „Speichern“ instead of this link.
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    createLink()
                  }}
                  className="w-20"
                />
              )}
            </div>
          </div>
          <div className="flex justify-end">{button}</div>
        </div>
      )}
    />
  )
}
