// „Öffentlicher Link“ in the share dialog (#516), for owner and editors, of a category (#882) for
// the owner only: anyone who has it can read without an account.
import type { ReactNode } from 'react'
import { foodly } from '../../api'
import type { PublicLink, ShareTarget } from '../../api/protocol'
import { publicCategoryLink, publicLink } from '../../lib/shareLink'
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

const list = ({ kind, id }: ShareTarget) =>
  kind === 'recipe' ? foodly.listPublicLinks(id) : foodly.listCategoryPublicLinks(id)
const create = ({ kind, id }: ShareTarget, expiresAt: string | null) =>
  kind === 'recipe' ? foodly.createPublicLink(id, expiresAt) : foodly.createCategoryPublicLink(id, expiresAt)
const remove = ({ kind, id }: ShareTarget, linkId: number) =>
  kind === 'recipe' ? foodly.deletePublicLink(id, linkId) : foodly.deleteCategoryPublicLink(id, linkId)

export function PublicLinks({
  target,
  title,
  notice,
  onChanged,
  onPendingChange,
  locked,
}: {
  target: ShareTarget
  title: string
  // Gets the active links once they are known, or have failed to load.
  notice?: (links: PublicLink[]) => ReactNode
  // A link was created or deleted.
  onChanged?: () => void
  onPendingChange: (pending: boolean) => void
  locked: boolean
}) {
  const links = useLinks(() => list(target), [target.kind, target.id])
  const [expiry, setExpiry] = useExpiry()

  return (
    <LinkSection
      target={target}
      title={title}
      texts={textsFor(THE_THING[target.kind])}
      links={links}
      create={() => {
        const until = expiresAt(expiry)
        if (until === 'past') return NOT_FUTURE
        return create(target, until).then((link) => {
          onChanged?.()
          return link
        })
      }}
      remove={async (link) => {
        await remove(target, link.id)
        onChanged?.()
      }}
      urlOf={(link) => (target.kind === 'recipe' ? publicLink : publicCategoryLink)(link.token)}
      notice={links.status !== 'loading' && notice?.(links.list)}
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
