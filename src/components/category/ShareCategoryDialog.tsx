// „Kategorie teilen“ (#879), for the owner only: people and groups, invite links and public links (#882), in the frame and
// with the parts of the recipe's dialog. People and groups are not saved before „Speichern“; links are saved at once, and
// so is „Zum Besitzer machen“, which closes the dialog. The caller keys it per opening.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Alert, AlertDescription, Button } from '@postxl/ui-components'
import { Loader2 } from 'lucide-react'
import { foodly } from '../../api'
import type { GroupId, RecipeMembers, UserCategory, UserId } from '../../api/protocol'
import { groupMemberIds } from '../../api/views'
import { useUsersSettled } from '../../catalog/CatalogProvider'
import { useCategoryActions } from '../../catalog/useCategoryActions'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import { joinAnd } from '../../lib/joinAnd'
import { PeoplePicker, type PickedGroup, type PickedPerson } from '../people/PeoplePicker'
import { MakeOwnerDialog } from '../share/MakeOwnerDialog'
import { groupsOf, lacksSomeone, listsOf, pickedFrom, roleIn, sameGroups, samePeople } from '../share/memberLists'
import { isDenied, SHARE_OFFLINE_HINT } from '../share/shareErrors'
import { ShareKinds, useShareKinds } from '../share/ShareKinds'
import { ShareShell, type ShareClose } from '../share/ShareShell'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import { PublicCategoryNotice } from './PublicCategoryNotice'
import { listsFrom, saveCategoryShares, type ShareChange } from './categoryShares'

const DESCRIPTION = 'Lege fest, wer diese Kategorie sehen oder bearbeiten kann.'
const EXPLANATION =
  'Alle Beteiligten sehen auch Rezepte, die später dazukommen. Bearbeiter können selbst welche hinzufügen.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'
const NO_LONGER = 'Du kannst diese Kategorie nicht mehr teilen.'
const ROLE_HINTS = {
  editor: 'Kann Rezepte ändern und hinzufügen',
  viewer: 'Kann die Rezepte nur ansehen',
}
const ONE_PRIVATE_GOES = 'Das Rezept, das hier nur für dich sichtbar ist, verschwindet aus der Kategorie.'
const PRIVATE_GO = 'Die Rezepte, die hier nur für dich sichtbar sind, verschwinden aus der Kategorie.'
const UNKNOWN_NAME = 'Unbekannte Person'

// 'partly': some of it is saved. `current` says whether the list shows the server's state again or still the choices.
type SaveError = { kind: 'failed' } | { kind: 'gone' } | { kind: 'partly'; failed: ShareChange[]; current: boolean }

export function ShareCategoryDialog({
  open,
  onClose,
  category: shown,
  onSaved,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  category: UserCategory
  // Also after a part of it: people and with them recipes may be gone from the category.
  onSaved?: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  // As it was on opening: after a handover the closing dialog must not turn into the new owner's.
  const [category] = useState(shown)
  // Turning the phone would mount the other shell and drop what is typed.
  const isDesktopNow = useIsDesktop()
  const [isDesktop] = useState(isDesktopNow)
  const touch = useCoarsePointer()
  const offline = useOffline()
  const { transfer, refresh } = useCategoryActions()
  const searchRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const formId = useId()
  const loaded = useRequest(() => foodly.getCategoryMembers(category.id), [category.id])
  const groups = useRequest(() => foodly.listGroups(), [])
  // What the server holds, as far as this dialog knows; null until it has answered.
  const [saved, setSaved] = useState<RecipeMembers | null>(null)
  const [people, setPeople] = useState<PickedPerson[]>([])
  const [pickedGroups, setPickedGroups] = useState<PickedGroup[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<SaveError | null>(null)
  const [newOwner, setNewOwner] = useState<UserId | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)

  const onOpenAutoFocus = useFocusOnOpen(searchRef)

  const show = (members: RecipeMembers) => {
    setSaved(members)
    setPeople(pickedFrom<PickedPerson>(members))
    setPickedGroups(pickedFrom<PickedGroup>(groupsOf(members)))
  }
  useEffect(() => {
    if (loaded.data) show(listsFrom(loaded.data))
  }, [loaded.data])
  useEffect(() => {
    if (!isDenied(loaded.error)) return
    setError({ kind: 'gone' })
    refresh()
  }, [loaded.error, refresh])

  const kinds = useShareKinds({ kind: 'category', id: category.id })
  const { creatingLink } = kinds

  const ready = saved !== null
  const gone = error?.kind === 'gone'
  const lists = listsOf(people, pickedGroups)
  const unsaved = saved !== null && !(samePeople(lists, saved) && sameGroups(lists, saved))

  // On opening there was no search field yet to focus.
  useEffect(() => {
    if (ready && !touch) searchRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the list first appears
  }, [ready])
  // „Speichern“ is gone with the 403/404 footer; „Schließen“ takes the focus over.
  useEffect(() => {
    // Looked up, not a ref: postxl's Close wrappers don't forward refs.
    if (gone) document.querySelector<HTMLElement>('[data-gone-close]')?.focus()
  }, [gone])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || creatingLink || offline || gone || saved === null) return
    if (!unsaved) {
      onClose()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const { failed, now, held } = await saveCategoryShares(category.id, saved, lists)
      // `shared`, and the recipes of whoever was taken out.
      refresh()
      onSaved?.()
      if (failed.length === 0) onClose()
      else {
        if (now) show(now)
        else setSaved(held)
        setError({ kind: 'partly', failed, current: now !== null })
      }
    } catch (err) {
      if (isDenied(err)) {
        refresh()
        // Some of it may have gone through before.
        onSaved?.()
      }
      setError({ kind: isDenied(err) ? 'gone' : 'failed' })
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const onlyMine = category.privateRecipes?.length ?? 0
  const groupNames = new Map<GroupId, string>([
    ...(loaded.data?.groups ?? []).map((g) => [g.groupId, g.name] as const),
    ...(groups.data ?? []).map((g) => [g.id, g.name] as const),
  ])
  const groupPeople = (id: GroupId) => {
    const group = groups.data?.find((g) => g.id === id)
    return group ? groupMemberIds(group) : []
  }

  // An editor's recipes go with them, unless a group keeps them in.
  const staying = new Set([
    category.user,
    ...people.map((p) => p.id),
    ...pickedGroups.flatMap((g) => groupPeople(g.id)),
  ])
  // Its people may include whoever is taken out here.
  const unknownGroup = pickedGroups.some((g) => groupPeople(g.id).length === 0)
  const goingPeople = (saved?.editors ?? []).filter((id) => !staying.has(id))
  const goingGroups = (saved?.editorGroups ?? []).filter(
    (id) =>
      roleIn(groupsOf(lists), id) === null &&
      (groupPeople(id).length === 0 || groupPeople(id).some((p) => !staying.has(p))),
  )
  const failedChanges = error?.kind === 'partly' ? error.failed : []
  const { users } = useUsersSettled([
    ...goingPeople,
    ...failedChanges.filter((c) => c.kind === 'person').map((c) => c.id),
  ])
  const personName = (id: UserId) => users.find((u) => u.id === id)?.name ?? UNKNOWN_NAME
  const groupName = (id: GroupId) => `‚${groupNames.get(id) ?? 'Andere Gruppe'}‘`
  const going = [...goingPeople.map(personName), ...goingGroups.map((id) => `Mitglieder von ${groupName(id)}`)]
  const several = goingPeople.length + goingGroups.length > 1 || goingGroups.length > 0

  const errorText = (e: SaveError) => {
    if (e.kind === 'gone') return NO_LONGER
    if (e.kind === 'failed') return SAVE_FAILED
    const who = joinAnd(e.failed.map((c) => (c.kind === 'person' ? personName(c.id) : groupName(c.id))))
    return `Nicht gespeichert: ${who}. ${e.current ? 'Die Liste zeigt den aktuellen Stand.' : 'Bitte versuch es noch einmal.'}`
  }

  const notices = (
    <>
      {going.length > 0 && !gone && (
        <p role="status" className="text-sm text-muted-foreground">
          Rezepte, die {joinAnd(going)} hinzugefügt {several ? 'haben' : 'hat'},{' '}
          {unknownGroup ? 'können aus der Kategorie verschwinden' : 'verschwinden aus der Kategorie'}.
        </p>
      )}
      {offline && !gone && <p className="text-sm text-muted-foreground">{SHARE_OFFLINE_HINT}</p>}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorText(error)}</AlertDescription>
        </Alert>
      )}
    </>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: ShareClose) =>
    gone ? (
      <Button asChild variant="outline">
        <Close data-gone-close>Schließen</Close>
      </Button>
    ) : kinds.kind !== 'people' && !unsaved && !pending && error === null ? (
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
          form={formId}
          aria-disabled={pending || offline || !ready || undefined}
          className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          Speichern
        </Button>
      </>
    )

  return (
    <ShareShell
      open={open}
      onOpenChange={(next) => {
        // Closing mid-request would leave the save running behind a closed dialog.
        if (!next && !pending && !creatingLink) onClose()
      }}
      isDesktop={isDesktop}
      title="Kategorie teilen"
      description={DESCRIPTION}
      formId={formId}
      formRef={formRef}
      onSubmit={(e) => void submit(e)}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
      notices={notices}
      footer={footer}
      confirmation={
        newOwner !== null && (
          <MakeOwnerDialog
            name={category.name}
            transfer={(to) => transfer(category.id, to)}
            userId={newOwner}
            unsaved={unsaved}
            // The server keeps them only for the owner who put them in.
            warning={onlyMine > 0 && (onlyMine === 1 ? ONE_PRIVATE_GOES : PRIVATE_GO)}
            onCancel={() => setNewOwner(null)}
            onGone={() => {
              setNewOwner(null)
              setError({ kind: 'gone' })
            }}
            // Back to the row's role menu; after a handover or a 403/404 there is none to go to (gone or locked).
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              formRef.current?.querySelector<HTMLElement>(`[data-role-of="${newOwner}"]:not(:disabled)`)?.focus()
            }}
            onDone={() => {
              onSaved?.()
              onClose()
            }}
          />
        )
      }
    >
      <ShareKinds
        kinds={kinds}
        enabled={!gone}
        title={category.name}
        locked={pending}
        takesOut={saved !== null && (lacksSomeone(lists, saved) || lacksSomeone(groupsOf(lists), groupsOf(saved)))}
        publicNotice={(links) => <PublicCategoryNotice id={category.id} links={links} />}
        // `hasPublicLink`.
        onPublicChanged={refresh}
      >
        <p className="text-sm text-muted-foreground">{EXPLANATION}</p>
        {saved !== null ? (
          <PeoplePicker
            owner={category.user}
            people={people}
            onChange={setPeople}
            groups={{
              picked: pickedGroups,
              onChange: setPickedGroups,
              mine: groups.data ?? [],
              loading: groups.status === 'loading',
              names: groupNames,
            }}
            roleHints={ROLE_HINTS}
            disabled={pending || gone}
            emptyText="Noch mit niemandem geteilt."
            searchRef={searchRef}
            listClassName={isDesktop ? 'max-h-80 overflow-y-auto' : undefined}
            // Only to a direct editor on the server who is still one here: anyone else, the server refuses (422).
            makeOwner={{
              eligible: (p) => p.role === 'editor' && saved.editors.includes(p.id),
              // The handover closes the dialog; a link that fails then would go unseen.
              disabled: offline || creatingLink,
              onPick: setNewOwner,
            }}
          />
        ) : loaded.status === 'error' ? (
          !gone && <ErrorState compact title="Beteiligte konnten nicht geladen werden" onRetry={loaded.reload} />
        ) : (
          <div className="space-y-2" aria-busy>
            <span className="sr-only">Beteiligte werden geladen</span>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
          </div>
        )}
      </ShareKinds>
    </ShareShell>
  )
}
