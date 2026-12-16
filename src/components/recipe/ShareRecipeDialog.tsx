// „Rezept teilen“ (#480): who may edit or view the recipe. Dialog on the desktop, bottom sheet on the phone, the same
// shell as CategoryEditDialog (design note in #480). Nothing is saved before „Speichern“; the caller keys it per
// opening, so every opening starts from the recipe's lists. „Zum Besitzer machen“ (#553) is saved at once after its own
// confirmation; the dialog then closes, because the former owner may no longer share.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
  Sheet,
  SheetClose,
  toast,
} from '@postxl/ui-components'
import { foodly, ApiError } from '../../api'
import type { Recipe, RecipeMembers, UserId } from '../../api/protocol'
import { useRequest } from '../../hooks/useRequest'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { recipeLink, shareLink } from '../../lib/shareLink'
import { plainTagText } from '../../lib/tagTokens'
import { useTags, useUserLookup } from '../../catalog/CatalogProvider'
import { BottomSheet } from '../BottomSheet'
import { PeoplePicker, type PickedPerson } from '../people/PeoplePicker'

const TITLE = 'Rezept teilen'
const DESCRIPTION = 'Lege fest, wer dieses Rezept sehen oder bearbeiten kann.'
export const SHARE_OFFLINE_HINT = 'Teilen geht nur online.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'
const NO_LONGER = 'Du kannst dieses Rezept nicht mehr teilen.'
const TRANSFER_FAILED = 'Das hat nicht geklappt. Bitte versuch es noch einmal.'

function initialPeople(recipe: Recipe): PickedPerson[] {
  return [
    ...recipe.editors.map((id): PickedPerson => ({ id, role: 'editor', initialRole: 'editor' })),
    ...recipe.viewers
      .filter((id) => !recipe.editors.includes(id))
      .map((id): PickedPerson => ({ id, role: 'viewer', initialRole: 'viewer' })),
  ]
}

const sameIds = (a: UserId[], b: UserId[]) => a.length === b.length && a.every((id) => b.includes(id))

const listsOf = (people: PickedPerson[]): RecipeMembers => ({
  editors: people.filter((p) => p.role === 'editor').map((p) => p.id),
  viewers: people.filter((p) => p.role === 'viewer').map((p) => p.id),
})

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
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const { byId: tags } = useTags()
  const searchRef = useRef<HTMLInputElement>(null)
  const [people, setPeople] = useState(() => initialPeople(recipe))
  // What the server holds, as far as this dialog knows: the recipe's lists on opening, then each PUT's answer. After
  // a half-done save (editors PUT ok, viewers PUT failed) the next „Speichern“ compares against this, not the old lists.
  const [saved, setSaved] = useState<RecipeMembers>(() => ({ editors: recipe.editors, viewers: recipe.viewers }))
  const formRef = useRef<HTMLFormElement>(null)
  const [pending, setPending] = useState(false)
  // 'failed': try again; 'gone': the recipe is no longer mine or no longer there (403/404), only closing is left.
  const [error, setError] = useState<'failed' | 'gone' | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  // Only a shortcut: still loading or failed, the section just isn't there.
  const groups = useRequest(() => foodly.listGroups(), [])
  const [newOwner, setNewOwner] = useState<UserId | null>(null)
  const lists = listsOf(people)
  const unsaved = !sameIds(lists.editors, saved.editors) || !sameIds(lists.viewers, saved.viewers)

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  // Desktop: straight into the search. Phone: the sheet itself, so the keyboard doesn't jump up.
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    if (isDesktop) searchRef.current?.focus()
    else (e.target as HTMLElement | null)?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || offline || error === 'gone') return
    const { editors, viewers } = lists
    if (!unsaved) {
      onClose()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      // Editors first, then viewers, as the spec has it. Demoted editors stay in the first list: the viewers PUT then
      // moves them over and they keep their access date (`myAccessSince`); dropped from editors first, they'd lose it.
      const demoted = saved.editors.filter((id) => viewers.includes(id))
      const half = await foodly.setEditors(recipe.id, [...editors, ...demoted])
      setSaved(half)
      // The head follows what the server holds, even if the second PUT fails.
      onSaved(half)
      const members = await foodly.setViewers(recipe.id, viewers)
      inFlight.current = false
      setPending(false)
      onSaved(members)
      onClose()
    } catch (err) {
      inFlight.current = false
      setPending(false)
      setError(err instanceof ApiError && (err.status === 403 || err.status === 404) ? 'gone' : 'failed')
    }
  }

  // „Speichern“ is gone with the 403/404 footer; „Schließen“ takes the focus over.
  useEffect(() => {
    // Looked up, not a ref: postxl's Close wrappers don't forward refs.
    if (error === 'gone') formRef.current?.querySelector<HTMLElement>('[data-gone-close]')?.focus()
  }, [error])

  const content = (
    <PeoplePicker
      owner={recipe.owner}
      people={people}
      onChange={setPeople}
      groups={groups.data ?? []}
      disabled={pending || error === 'gone'}
      emptyText="Noch mit niemandem geteilt."
      searchRef={searchRef}
      listClassName={isDesktop ? 'max-h-80 overflow-y-auto' : undefined}
      // Only someone who is an editor on the server and still one here: anyone else, the server refuses (422).
      makeOwner={{
        eligible: (p) => p.role === 'editor' && saved.editors.includes(p.id),
        disabled: offline,
        onPick: setNewOwner,
      }}
    />
  )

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
  // Left of the dialog's own buttons: it shares, it doesn't save or close. type="button", or it would submit the form.
  const shareLinkButton = link !== null && (
    <Button
      type="button"
      variant="ghost"
      onClick={() => void shareLink({ url: link, title: plainTagText(recipe.name, tags) })}
      className="mr-auto gap-1.5"
    >
      <Link2 aria-hidden className="size-4" />
      Link teilen
    </Button>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode =>
    error === 'gone' ? (
      <Button asChild variant="outline">
        <Close data-gone-close>Schließen</Close>
      </Button>
    ) : (
      <>
        {shareLinkButton}
        <Button asChild variant="outline">
          <Close disabled={pending}>Abbrechen</Close>
        </Button>
        {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
        <Button
          type="submit"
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
          className="sm:max-w-md"
        >
          <form ref={formRef} onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {content}
            {notices}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
          {makeOwnerDialog}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        scroll
        title={TITLE}
        description={DESCRIPTION}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form ref={formRef} onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {content}
          {notices}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
        {makeOwnerDialog}
      </BottomSheet>
    </Sheet>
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
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) onGone()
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
