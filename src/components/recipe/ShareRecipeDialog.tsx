// „Rezept teilen“ (#480): who may edit or view the recipe. Dialog on the desktop, bottom sheet on the phone, the same
// shell as CategoryEditDialog (design note in #480). Nothing is saved before „Speichern“; the caller keys it per
// opening, so every opening starts from the recipe's lists.
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import {
  Alert,
  AlertDescription,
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
} from '@postxl/ui-components'
import { foodly, ApiError } from '../../api'
import type { Recipe, RecipeMembers, UserId } from '../../api/protocol'
import { useRequest } from '../../hooks/useRequest'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { BottomSheet } from '../BottomSheet'
import { PeoplePicker, type PickedPerson } from '../people/PeoplePicker'

const TITLE = 'Rezept teilen'
const DESCRIPTION = 'Lege fest, wer dieses Rezept sehen oder bearbeiten kann.'
export const SHARE_OFFLINE_HINT = 'Teilen geht nur online.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'
const NO_LONGER = 'Du kannst dieses Rezept nicht mehr teilen.'

function initialPeople(recipe: Recipe): PickedPerson[] {
  return [
    ...recipe.editors.map((id): PickedPerson => ({ id, role: 'editor', initialRole: 'editor' })),
    ...recipe.viewers
      .filter((id) => !recipe.editors.includes(id))
      .map((id): PickedPerson => ({ id, role: 'viewer', initialRole: 'viewer' })),
  ]
}

const sameIds = (a: UserId[], b: UserId[]) => a.length === b.length && a.every((id) => b.includes(id))

export function ShareRecipeDialog({
  open,
  onClose,
  recipe,
  onSaved,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  recipe: Recipe
  onSaved: (members: RecipeMembers) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const searchRef = useRef<HTMLInputElement>(null)
  const [people, setPeople] = useState(() => initialPeople(recipe))
  const [pending, setPending] = useState(false)
  // 'failed': try again; 'gone': the recipe is no longer mine or no longer there (403/404), only closing is left.
  const [error, setError] = useState<'failed' | 'gone' | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  // Only a shortcut: still loading or failed, the section just isn't there.
  const groups = useRequest(() => foodly.listGroups(), [])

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
    const editors = people.filter((p) => p.role === 'editor').map((p) => p.id)
    const viewers = people.filter((p) => p.role === 'viewer').map((p) => p.id)
    if (sameIds(editors, recipe.editors) && sameIds(viewers, recipe.viewers)) {
      onClose()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      // Editors first, then viewers, as the spec has it. Demoted editors stay in the first list: the viewers PUT then
      // moves them over and they keep their access date (`myAccessSince`); dropped from editors first, they'd lose it.
      const demoted = recipe.editors.filter((id) => viewers.includes(id))
      await foodly.setEditors(recipe.id, [...editors, ...demoted])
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

  const content = (
    <PeoplePicker
      owner={recipe.owner}
      people={people}
      onChange={setPeople}
      groups={groups.data ?? []}
      disabled={pending || error === 'gone'}
      emptyText="Noch mit niemandem geteilt."
      searchRef={searchRef}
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

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode =>
    error === 'gone' ? (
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
          aria-disabled={pending || offline || undefined}
          className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          Speichern
        </Button>
      </>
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
          <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {/* Head and footer stay put, the people scroll. */}
            <div className="max-h-80 overflow-y-auto">{content}</div>
            {notices}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        title={TITLE}
        description={DESCRIPTION}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {content}
          {notices}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
      </BottomSheet>
    </Sheet>
  )
}
