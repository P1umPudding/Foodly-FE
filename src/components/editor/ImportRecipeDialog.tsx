// "Aus URL importieren" (#358): a recipe page's schema.org/Recipe becomes the new draft. Most sites block a direct fetch
// from the browser (CORS), so pasting the page source is the second way in: a switcher picks either (#403), and a
// refusal switches to pasting by itself. A Dialog on the desktop, a bottom sheet on the phone, like
// PasteIngredientsDialog. The caller keys it per opening.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Sheet,
  SheetClose,
  Spinner,
  Textarea,
} from '@postxl/ui-components'
import { BottomSheet } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { foodly } from '../../api'
import { useIngredients, useTags } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { extractRecipe, MAX_SOURCE_LENGTH } from '../../import/jsonLd'
import { importedFromRecipe, type ImportedDraft } from '../../editor/imported'
import type { ImportErrorKind } from '../../api/importPage'

const TITLE = 'Aus URL importieren'
const HINT = 'Übernimmt Titel, Zutaten, Schritte, Zeiten und Nährwerte. Bitte danach prüfen.'

type Mode = 'url' | 'source'
const MODES: { value: Mode; label: string }[] = [
  { value: 'url', label: 'Adresse' },
  { value: 'source', label: 'Quelltext einfügen' },
]

// Lives in the lazily loaded importPage module, so it is recognised by name rather than by instanceof.
const importErrorKind = (e: unknown): ImportErrorKind | null =>
  e instanceof Error && e.name === 'ImportError' ? (e as Error & { kind: ImportErrorKind }).kind : null

export function ImportRecipeDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: (imported: ImportedDraft) => void
}) {
  const isDesktop = useIsDesktop()
  const { byId: tagsById } = useTags()
  const { byId: ingredientsById } = useIngredients()
  const [url, setUrl] = useState('')
  const [mode, setMode] = useState<Mode>('url')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The address the browser refused; the hint and its link stay tied to it until the address changes.
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null)
  // The field to focus once a fetch has ended: the url field was disabled meanwhile, or is gone after a refusal. A new
  // object each time, so a second refusal on the same address moves the focus again.
  const [focusAfterFetch, setFocusAfterFetch] = useState<{ id: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const hintId = useId()

  useEffect(() => {
    return () => abort.current?.abort()
  }, [])

  // By id: the postxl Input and Textarea don't forward their refs.
  useEffect(() => {
    if (!busy && focusAfterFetch) bodyRef.current?.querySelector<HTMLElement>(`#${focusAfterFetch.id}`)?.focus()
  }, [busy, focusAfterFetch])

  const finish = (text: string, sourceUrl: string | null) => {
    const recipe = extractRecipe(text)
    onImported(
      importedFromRecipe(recipe, sourceUrl, {
        tags: Object.values(tagsById).filter((t) => t !== undefined),
        ingredients: Object.values(ingredientsById).filter((i) => i !== undefined),
      }),
    )
    onClose()
  }

  const fromUrl = async () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setError(null)
    try {
      const text = await foodly.fetchRecipePage(url, controller.signal)
      if (controller.signal.aborted) return
      finish(text, url.trim())
    } catch (e) {
      if (controller.signal.aborted) return
      if (importErrorKind(e) === 'blocked') {
        // Parseable: fetchRecipePage only reports 'blocked' after it has checked the address.
        setBlockedUrl(url.trim())
        setMode('source')
        setFocusAfterFetch({ id: 'import-source' })
      } else {
        setError(e instanceof Error ? e.message : 'Import fehlgeschlagen.')
        setFocusAfterFetch({ id: 'import-url' })
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null
        setBusy(false)
      }
    }
  }

  // Only a web address becomes the source; anything else in the field leaves the page's own url.
  const typedUrl = /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null

  const fromSource = () => {
    setError(null)
    try {
      finish(source, typedUrl)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import fehlgeschlagen.')
    }
  }

  const empty = mode === 'source' ? source.trim() === '' : url.trim() === ''
  // The forms are noValidate: the browser's check of the url field would block pasting a page source, and the url
  // path validates itself (fetchRecipePage).
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (empty || busy) return
    if (mode === 'source') fromSource()
    else void fromUrl()
  }

  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
  }

  // Radix would focus the switcher, the first focusable; the address is what the user came to enter.
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('#import-url')?.focus()
  }

  const onOpenChange = (next: boolean) => {
    if (next) return
    abort.current?.abort()
    onClose()
  }

  // A stray click next to the dialog shouldn't throw away a pasted page; Abbrechen and Escape still close it.
  const onInteractOutside = (e: Event) => {
    if (source.trim() !== '' || busy) e.preventDefault()
  }

  const hint = mode === 'source' && blockedUrl !== null
  const body = (
    <div ref={bodyRef} className="flex flex-col gap-3">
      <Segment
        aria-label="Importweg"
        value={mode}
        onChange={switchMode}
        options={MODES}
        withLabels
        full
        disabled={busy}
      />
      {mode === 'url' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="import-url">Webadresse des Rezepts</Label>
          <Input
            id="import-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://www.beispiel.de/rezept"
            value={url}
            disabled={busy}
            onChange={(e) => {
              setUrl(e.target.value)
              setError(null)
              setBlockedUrl(null)
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {hint && (
            <p id={hintId} className="text-sm text-muted-foreground">
              {new URL(blockedUrl).hostname.replace(/^www\./, '')} erlaubt keinen Abruf aus dem Browser. In der
              Foodly-App klappt es direkt. Hier:{' '}
              {/* A link inside the sentence, like the source link on the recipe page. Only the web gets here (natively
                  the page is fetched without CORS), so no in-app browser. */}
              <a
                href={blockedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                Seite öffnen<span className="sr-only"> (neuer Tab)</span>
              </a>
              , Quelltext (Strg+U) kopieren und einfügen.
            </p>
          )}
          <Label htmlFor="import-source">Seitenquelltext einfügen</Label>
          <Textarea
            id="import-source"
            rows={6}
            maxLength={MAX_SOURCE_LENGTH}
            placeholder={'<html> … <script type="application/ld+json"> … </html>'}
            aria-describedby={hint ? hintId : undefined}
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              setError(null)
            }}
          />
          {typedUrl !== null && <p className="text-xs break-all text-muted-foreground">Quelle: {typedUrl}</p>}
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">Demo: Abruf vom Gerät, der Import über den Server folgt.</p>
    </div>
  )

  const cancel = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <Button asChild variant="outline">
      <Close>Abbrechen</Close>
    </Button>
  )
  const submit = (
    <Button type="submit" disabled={empty} aria-busy={busy} className="gap-1.5">
      {busy && <Spinner className="size-4" />}
      Importieren
    </Button>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onOpenAutoFocus={onOpenAutoFocus} onInteractOutside={onInteractOutside}>
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription>{HINT}</DialogDescription>
            </DialogHeader>
            {body}
            <DialogFooter>
              {cancel(DialogClose)}
              {submit}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        title={TITLE}
        description={HINT}
        onOpenAutoFocus={onOpenAutoFocus}
        onInteractOutside={onInteractOutside}
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {/* Visible copy of the sheet's sr-only description, hidden from screen readers so it isn't read twice. */}
          <p aria-hidden className="text-sm text-muted-foreground">
            {HINT}
          </p>
          {body}
          <div className="flex justify-end gap-2">
            {cancel(SheetClose)}
            {submit}
          </div>
        </form>
      </BottomSheet>
    </Sheet>
  )
}
