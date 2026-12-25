// „Rezept teilen“ (#480): who may edit or view the recipe, people and groups (#600). For every role: owner and editors
// change everything, a viewer only adds viewers, only the owner hands the recipe on. Owner and editors also choose
// invite links and public links here (#874), which are saved at once. Dialog on the desktop, bottom sheet on the phone,
// the same shell as CategoryEditDialog (design note in #480). People and groups are not saved before „Speichern“; the
// caller keys it per opening, so every opening starts from the recipe's lists. „Zum Besitzer machen“ (#553) is saved at once after its own
// confirmation; the dialog then closes, because the rights in it have changed.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link2, Loader2 } from 'lucide-react'
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SheetClose,
  toast,
} from '@postxl/ui-components'
import { foodly, ApiError } from '../../api'
import type { Recipe, RecipeMembers, ShareTarget, UserId } from '../../api/protocol'
import { membersOf, myRole } from '../../api/views'
import { useRequest } from '../../hooks/useRequest'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { recipeLink, shareLink } from '../../lib/shareLink'
import { plainTagText } from '../../lib/tagTokens'
import { useCurrentUserId, useTags, useUserLookup } from '../../catalog/CatalogProvider'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { InviteLinks, isOpenInvite } from '../share/InviteLinks'
import { PublicLinks } from '../share/PublicLinks'
import { useLinks } from '../share/useLinks'
import { PeoplePicker, type PickedGroup, type PickedPerson } from '../people/PeoplePicker'

const TITLE = 'Rezept teilen'
const DESCRIPTION = 'Lege fest, wer dieses Rezept sehen oder bearbeiten kann.'
const VIEWER_DESCRIPTION = 'Sieh, wer Zugriff auf dieses Rezept hat, und lade weitere Personen ein.'
const VIEWER_HINT = 'Du kannst weitere Personen zum Ansehen einladen. Entfernen können Besitzer und Bearbeiter.'
export const SHARE_OFFLINE_HINT = 'Teilen geht nur online.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'
const NO_LONGER = 'Du kannst dieses Rezept nicht mehr teilen.'
const TRANSFER_FAILED = 'Das hat nicht geklappt. Bitte versuch es noch einmal.'

const OPEN_INVITES = 'Es gibt noch aktive Einladungslinks.'
const INVITES_UNKNOWN = 'Ob es noch aktive Einladungslinks gibt, ließ sich nicht prüfen.'

type Kind = 'people' | 'invite' | 'public'
const KINDS: { value: Kind; label: string }[] = [
  { value: 'people', label: 'Personen und Gruppen' },
  { value: 'invite', label: 'Einladungslink' },
  { value: 'public', label: 'Öffentlicher Link' },
]

const isDenied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404)

function initialPeople(recipe: Recipe): PickedPerson[] {
  return [
    ...recipe.editors.map((id): PickedPerson => ({ id, role: 'editor', initialRole: 'editor' })),
    ...recipe.viewers
      .filter((id) => !recipe.editors.includes(id))
      .map((id): PickedPerson => ({ id, role: 'viewer', initialRole: 'viewer' })),
  ]
}

function initialGroups(recipe: Recipe): PickedGroup[] {
  const { editorGroups, viewerGroups } = membersOf(recipe)
  return [
    ...editorGroups.map((id): PickedGroup => ({ id, role: 'editor', initialRole: 'editor' })),
    ...viewerGroups.map((id): PickedGroup => ({ id, role: 'viewer', initialRole: 'viewer' })),
  ]
}

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id))

const idsWith = (role: 'editor' | 'viewer', picked: (PickedPerson | PickedGroup)[]) =>
  picked.filter((p) => p.role === role).map((p) => p.id)
const listsOf = (people: PickedPerson[], groups: PickedGroup[]): RecipeMembers => ({
  editors: idsWith('editor', people),
  viewers: idsWith('viewer', people),
  editorGroups: idsWith('editor', groups),
  viewerGroups: idsWith('viewer', groups),
})
const samePeople = (a: RecipeMembers, b: RecipeMembers) =>
  sameIds(a.editors, b.editors) && sameIds(a.viewers, b.viewers)
const sameGroups = (a: RecipeMembers, b: RecipeMembers) =>
  sameIds(a.editorGroups, b.editorGroups) && sameIds(a.viewerGroups, b.viewerGroups)

type Lists = { editors: number[]; viewers: number[] }
const groupsOf = (m: RecipeMembers): Lists => ({ editors: m.editorGroups, viewers: m.viewerGroups })
const roleIn = (l: Lists, id: number) => (l.editors.includes(id) ? 'editor' : l.viewers.includes(id) ? 'viewer' : null)

// `now` with what changed from `base` to `wanted`. Someone added here who got in meanwhile keeps the higher role.
function mergeLists(now: Lists, base: Lists, wanted: Lists): Lists {
  const ids = [...new Set([...now.editors, ...now.viewers, ...wanted.editors, ...wanted.viewers])]
  const roleOfId = (id: number) => {
    const [is, was, want] = [roleIn(now, id), roleIn(base, id), roleIn(wanted, id)]
    if (want === was) return is
    return was === null && is === 'editor' ? is : want
  }
  return {
    editors: ids.filter((id) => roleOfId(id) === 'editor'),
    viewers: ids.filter((id) => roleOfId(id) === 'viewer'),
  }
}

function applyChanges(now: RecipeMembers, base: RecipeMembers, wanted: RecipeMembers): RecipeMembers {
  const people = mergeLists(now, base, wanted)
  const groups = mergeLists(groupsOf(now), groupsOf(base), groupsOf(wanted))
  return { ...people, editorGroups: groups.editors, viewerGroups: groups.viewers }
}

// The picker's entries for lists read again while it is open. Whoever was there keeps their place.
function pickedAgain<T extends PickedPerson | PickedGroup>(picked: T[], wanted: Lists, server: Lists): T[] {
  const ids = new Set([...picked.map((p) => p.id), ...wanted.editors, ...wanted.viewers])
  return [...ids].flatMap((id) => {
    const role = roleIn(wanted, id)
    return role ? [{ id, role, initialRole: roleIn(server, id) } as T] : []
  })
}

const allIds = (l: Lists) => [...l.editors, ...l.viewers]
const lacksSomeone = (wanted: Lists, server: Lists) => allIds(server).some((id) => roleIn(wanted, id) === null)

function onlyKnown(members: RecipeMembers, ...known: RecipeMembers[]): RecipeMembers {
  const people = new Set(known.flatMap((m) => [...m.editors, ...m.viewers]))
  const groups = new Set(known.flatMap((m) => [...m.editorGroups, ...m.viewerGroups]))
  return {
    editors: members.editors.filter((id) => people.has(id)),
    viewers: members.viewers.filter((id) => people.has(id)),
    editorGroups: members.editorGroups.filter((id) => groups.has(id)),
    viewerGroups: members.viewerGroups.filter((id) => groups.has(id)),
  }
}

export function ShareRecipeDialog({
  open,
  onClose,
  recipe,
  onSaved,
  onTransferred,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  recipe: Recipe
  onSaved: (members: RecipeMembers) => void
  // The recipe as the server returns it after the handover; the caller is an editor in it.
  onTransferred: (recipe: Recipe) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  // As it was on opening: turning the phone would mount the other shell, and with it drop an open QR code and the choices
  // for a new link.
  const isDesktopNow = useIsDesktop()
  const [isDesktop] = useState(isDesktopNow)
  const offline = useOffline()
  const { byId: tags } = useTags()
  const searchRef = useRef<HTMLInputElement>(null)
  const me = useCurrentUserId()
  const role = myRole(recipe, me)
  const addOnly = role !== 'owner' && role !== 'editor'
  const [people, setPeople] = useState(() => initialPeople(recipe))
  const [pickedGroups, setPickedGroups] = useState(() => initialGroups(recipe))
  // What the server holds, as far as this dialog knows: the recipe's lists on opening, then each PUT's answer. After
  // a half-done save (editors PUT ok, viewers PUT failed) the next „Speichern“ compares against this, not the old lists.
  const [saved, setSaved] = useState<RecipeMembers>(() => membersOf(recipe))
  const formRef = useRef<HTMLFormElement>(null)
  const linkHintId = useId()
  const formId = useId()
  const [pending, setPending] = useState(false)
  const [creatingInvite, setCreatingInvite] = useState(false)
  const [creatingPublic, setCreatingPublic] = useState(false)
  const creatingLink = creatingInvite || creatingPublic
  const [kind, setKind] = useState<Kind>('people')
  // Public links are asked for once they are looked at. A section stays mounted then, so switching drops nothing.
  const [publicSeen, setPublicSeen] = useState(false)
  // 'failed': try again; 'gone': the right to share is gone or the recipe is no longer there (403/404), only closing is left.
  const [error, setError] = useState<'failed' | 'gone' | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  // Names and chips: failed, there are no chips and shared groups stay without a name.
  const groups = useRequest(() => foodly.listGroups(), [])
  const [newOwner, setNewOwner] = useState<UserId | null>(null)
  const lists = listsOf(people, pickedGroups)
  const unsaved = !samePeople(lists, saved) || !sameGroups(lists, saved)
  const target: ShareTarget = { kind: 'recipe', id: recipe.id }
  const invites = useLinks(() => foodly.invites.list(target), [recipe.id], !addOnly)
  const takesOut = lacksSomeone(lists, saved) || lacksSomeone(groupsOf(lists), groupsOf(saved))

  // The recipe may be an older copy: someone may have accepted an invite since. Read again on opening, under the changes
  // already made here; once a save has begun, that one reads the lists itself.
  const fresh = useRequest(() => foodly.getRecipeShares(recipe.id), [recipe.id])
  const saveBegun = useRef(false)
  useEffect(() => {
    const now = fresh.data
    if (now === null || saveBegun.current) return
    const next = applyChanges(now, saved, lists)
    setPeople(pickedAgain(people, next, now))
    setPickedGroups(pickedAgain(pickedGroups, groupsOf(next), groupsOf(now)))
    setSaved(now)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer, on top of the choices as they are then
  }, [fresh.data])
  useEffect(() => {
    // Any other failure: the lists as they were are good enough, „Speichern“ reads them again.
    if (isDenied(fresh.error)) setError('gone')
  }, [fresh.error])

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending && !creatingLink) onClose()
  }

  const onOpenAutoFocus = useFocusOnOpen(searchRef)

  // The server's lists may have moved on since the recipe was read (others share, too), so each save reads them again and
  // puts only the changes made here on top. A viewer's save depends on it: the server refuses lists that lack someone.
  const save = async () => {
    const now = await foodly.getRecipeShares(recipe.id)
    const next = applyChanges(now, saved, lists)
    // `saved` only ever knows the entries this dialog shows; anyone else in an answer would look removed here later.
    const keep = (members: RecipeMembers) => {
      setSaved((before) => onlyKnown(members, before, lists))
      onSaved(members)
    }
    if (!samePeople(next, now)) {
      if (!addOnly) {
        // Editors first, then viewers, as the spec has it. Demoted editors stay in the first list: the viewers PUT then
        // moves them over and they keep their access date (`myAccessSince`); dropped from editors first, they'd lose it.
        const demoted = now.editors.filter((id) => next.viewers.includes(id))
        keep(await foodly.setEditors(recipe.id, [...next.editors, ...demoted]))
      }
      keep(await foodly.setViewers(recipe.id, next.viewers))
    }
    // Last: taking out the group that makes me an editor ends my right to save the rest.
    if (!sameGroups(next, now))
      keep(await foodly.setGroupShares(recipe.id, { editors: next.editorGroups, viewers: next.viewerGroups }))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || creatingLink || offline || error === 'gone') return
    if (!unsaved) {
      onClose()
      return
    }
    inFlight.current = true
    saveBegun.current = true
    setPending(true)
    setError(null)
    try {
      await save()
      inFlight.current = false
      setPending(false)
      onClose()
    } catch (err) {
      inFlight.current = false
      setPending(false)
      setError(isDenied(err) ? 'gone' : 'failed')
    }
  }

  // „Speichern“ is gone with the 403/404 footer; „Schließen“ takes the focus over.
  useEffect(() => {
    // Looked up, not a ref: postxl's Close wrappers don't forward refs.
    if (error === 'gone') document.querySelector<HTMLElement>('[data-gone-close]')?.focus()
  }, [error])

  const content = (
    <PeoplePicker
      owner={recipe.owner}
      people={people}
      onChange={setPeople}
      ownerIsMe={recipe.owner === me}
      me={me}
      addOnly={addOnly}
      groups={{
        picked: pickedGroups,
        onChange: setPickedGroups,
        mine: groups.data ?? [],
        loading: groups.status === 'loading',
      }}
      disabled={pending || error === 'gone'}
      emptyText="Noch mit niemandem geteilt."
      searchRef={searchRef}
      listClassName={isDesktop ? 'max-h-80 overflow-y-auto' : undefined}
      // Only the owner, and only to someone who is a direct editor on the server and still one here: anyone else, the
      // server refuses (422).
      makeOwner={
        role === 'owner'
          ? {
              eligible: (p) => p.role === 'editor' && saved.editors.includes(p.id),
              disabled: offline,
              onPick: setNewOwner,
            }
          : undefined
      }
    />
  )

  const linksToo = !addOnly && error !== 'gone'
  const shown = linksToo ? kind : 'people'
  const plainName = plainTagText(recipe.name, tags)

  const description = addOnly ? VIEWER_DESCRIPTION : DESCRIPTION
  const hint = addOnly && <p className="text-sm text-muted-foreground">{VIEWER_HINT}</p>

  const notices = (
    <>
      {offline && error !== 'gone' && <p className="text-sm text-muted-foreground">{SHARE_OFFLINE_HINT}</p>}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error === 'gone' ? NO_LONGER : SAVE_FAILED}</AlertDescription>
        </Alert>
      )}
    </>
  )

  const link = recipeLink(recipe.id)
  // Not „Link teilen“: that is what the public links are for (#516).
  // Above the dialog's own buttons: it shares, it doesn't save or close. type="button", or it would submit the form.
  const recipeLinkRow = link !== null && error !== 'gone' && (
    <div className="-mx-3 flex items-center">
      <Button
        type="button"
        variant="ghost"
        aria-describedby={linkHintId}
        onClick={() => void shareLink({ url: link, title: plainName })}
        className="gap-1.5"
      >
        <Link2 aria-hidden className="size-4" />
        Link zum Rezept
      </Button>
      <p id={linkHintId} className="text-xs text-muted-foreground">
        Nur für Personen mit Zugriff
      </p>
    </div>
  )

  const body = (
    <>
      {linksToo && (
        <Segment
          aria-label="Art des Teilens"
          value={kind}
          onChange={(next) => {
            setKind(next)
            if (next === 'public') setPublicSeen(true)
          }}
          options={KINDS}
          withLabels
          full
          // Two lines on the phone, where three labels don't fit side by side.
          itemClassName="h-auto min-h-8 min-w-0 self-stretch py-1 leading-tight sm:flex-auto phone:whitespace-normal touch:min-h-10 phone:text-xs"
        />
      )}
      <div hidden={shown !== 'people'} className="flex flex-col gap-4">
        {hint}
        {content}
        {recipeLinkRow}
      </div>
      {linksToo && (
        <div hidden={shown !== 'invite'}>
          <InviteLinks
            target={target}
            title={plainName}
            links={invites}
            onPendingChange={setCreatingInvite}
            locked={pending}
          />
        </div>
      )}
      {linksToo && publicSeen && (
        <div hidden={shown !== 'public'}>
          <PublicLinks target={target} title={plainName} onPendingChange={setCreatingPublic} locked={pending} />
        </div>
      )}
      {linksToo && takesOut && (invites.status === 'error' || invites.list.some(isOpenInvite)) && (
        <p role="status" className="text-sm text-muted-foreground">
          {invites.status === 'error' ? INVITES_UNKNOWN : OPEN_INVITES}
        </p>
      )}
    </>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode =>
    error === 'gone' ? (
      <Button asChild variant="outline">
        <Close data-gone-close>Schließen</Close>
      </Button>
    ) : shown !== 'people' && !unsaved && !pending && error === null ? (
      // Links are saved already.
      <Button asChild variant="outline">
        <Close>Schließen</Close>
      </Button>
    ) : (
      <>
        <Button asChild variant="outline">
          <Close disabled={pending}>Abbrechen</Close>
        </Button>
        {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
        <Button
          type="submit"
          // On the phone the footer stands outside the form.
          form={formId}
          aria-disabled={pending || offline || undefined}
          className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          Speichern
        </Button>
      </>
    )

  const makeOwnerDialog = newOwner !== null && (
    <MakeOwnerDialog
      recipe={recipe}
      userId={newOwner}
      unsaved={unsaved}
      onCancel={() => setNewOwner(null)}
      onGone={() => {
        setNewOwner(null)
        setError('gone')
      }}
      // Back to the row's role menu; after a handover or a 403/404 there is none to go to (gone or locked).
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        formRef.current?.querySelector<HTMLElement>(`[data-role-of="${newOwner}"]:not(:disabled)`)?.focus()
      }}
      onDone={(updated) => {
        onTransferred(updated)
        onClose()
      }}
    />
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        >
          <form id={formId} ref={formRef} onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{description}</DialogDescription>
            </DialogHeader>
            {body}
            {notices}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
          {makeOwnerDialog}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <BottomSheetRoot open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        scroll
        title={TITLE}
        description={description}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        // With the notices: at the end of the scroll region a failed save could go unseen.
        footer={
          <div className="flex flex-col gap-3 border-t px-4 py-3">
            {notices}
            <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
          </div>
        }
      >
        <form id={formId} ref={formRef} onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {body}
        </form>
        {makeOwnerDialog}
      </BottomSheet>
    </BottomSheetRoot>
  )
}

function MakeOwnerDialog({
  recipe,
  userId,
  unsaved,
  onCancel,
  onGone,
  onDone,
  onCloseAutoFocus,
}: {
  recipe: Recipe
  userId: UserId
  unsaved: boolean
  onCancel: () => void
  // 403/404: no longer mine or no longer there; the share dialog takes over with its „Schließen“.
  onGone: () => void
  onDone: (recipe: Recipe) => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const { byId: tags } = useTags()
  const offline = useOffline()
  const name = useUserLookup(userId).user?.name ?? 'Unbekannte Person'
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)

  const confirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const updated = await foodly.transferOwnership(recipe.id, userId)
      toast.success(`${name} ist jetzt Besitzer`)
      onDone(updated)
    } catch (err) {
      inFlight.current = false
      setPending(false)
      if (isDenied(err)) onGone()
      else setError(TRANSFER_FAILED)
    }
  }

  return (
    <AlertDialog open onOpenChange={(next) => !next && !pending && onCancel()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Zum Besitzer machen?</AlertDialogTitle>
          <AlertDialogDescription>
            <strong>{name}</strong> wird Besitzer von ‚{plainTagText(recipe.name, tags)}‘. Du bleibst Bearbeiter.
            Rückgängig machen kann das danach nur {name}.{unsaved && ' Nicht gespeicherte Änderungen gehen verloren.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && <p className="text-sm text-muted-foreground">{SHARE_OFFLINE_HINT}</p>}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: that one closes the dialog before the request has answered.
              aria-disabled keeps the focus inside while it runs, as in DeleteRecipeDialog. */}
          <Button
            onClick={() => void confirm()}
            aria-disabled={pending || offline || undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
            Zum Besitzer machen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
