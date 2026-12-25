// „Öffentlicher Link“ in the share dialog (#516), for owner and editors: anyone who has it can read without an account.
import { foodly } from '../../api'
import type { ShareTarget } from '../../api/protocol'
import { publicLink } from '../../lib/shareLink'
import { ExpiryField, expiresAt, NOT_FUTURE, useExpiry } from './expiry'
import { LinkSection, type LinkTexts } from './LinkSection'
import { THE_THING } from './target'
import { useLinks } from './useLinks'

const textsFor = (thing: string): LinkTexts => ({
  heading: 'Öffentlicher Link',
  intro: `Wer den Link hat, kann ${thing} ohne Konto ansehen, aber nicht ändern.`,
  create: 'Link erzeugen',
  created: 'Link erzeugt',
  createFailed: 'Der Link konnte nicht erzeugt werden. Bitte versuch es noch einmal.',
  tooMany: 'Mehr als 20 aktive Links gehen nicht. Lösche zuerst einen.',
  list: 'Aktive Links',
  remove: 'Löschen',
  removed: 'Link gelöscht',
  removeFailed: 'Löschen hat nicht geklappt. Bitte versuch es noch einmal.',
  removeTitle: 'Link löschen?',
  removeText: `Wer diesen Link hat, kann ${thing} damit nicht mehr ansehen. Das lässt sich nicht rückgängig machen.`,
})

export function PublicLinks({
  target,
  title,
  onPendingChange,
  locked,
}: {
  target: ShareTarget
  title: string
  onPendingChange: (pending: boolean) => void
  locked: boolean
}) {
  const links = useLinks(() => foodly.listPublicLinks(target.id), [target.id])
  const [expiry, setExpiry] = useExpiry()

  return (
    <LinkSection
      target={target}
      title={title}
      texts={textsFor(THE_THING[target.kind])}
      links={links}
      create={() => {
        const until = expiresAt(expiry)
        return until === 'past' ? NOT_FUTURE : foodly.createPublicLink(target.id, until)
      }}
      remove={(link) => foodly.deletePublicLink(target.id, link.id)}
      urlOf={(link) => publicLink(link.token)}
      onPendingChange={onPendingChange}
      locked={locked}
      form={({ button, pending, clearError }) => (
        <ExpiryField
          value={expiry}
          onChange={(next) => {
            setExpiry(next)
            clearError()
          }}
          disabled={pending}
        >
          {button}
        </ExpiryField>
      )}
    />
  )
}
