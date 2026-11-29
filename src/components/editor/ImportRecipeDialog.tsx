// "Aus URL importieren" (#358): a recipe page's schema.org/Recipe becomes the new draft. Most sites block a direct fetch
// from the browser (CORS), so pasting the page source is the second way in, offered right after such a refusal. A
// Dialog on the desktop, a bottom sheet on the phone, like PasteIngredientsDialog. The caller keys it per opening.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
import { foodly } from '../../api'
import { useIngredients, useTags } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { extractRecipe, MAX_SOURCE_LENGTH } from '../../import/jsonLd'
import { importedFromRecipe, type ImportedDraft } from '../../editor/imported'
import type { ImportErrorKind } from '../../api/importPage'

const TITLE = 'Aus URL importieren'
const HINT = 'Übernimmt Titel, Zutaten, Schritte, Zeiten und Nährwerte. Bitte danach prüfen.'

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
  const [pasting, setPasting] = useState(false)
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => abort.current?.abort()
  }, [])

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
      const kind = importErrorKind(e)
      if (kind === 'blocked') {
        setBlocked(true)
        setPasting(true)
      }
      setError(e instanceof Error ? e.message : 'Import fehlgeschlagen.')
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

  const empty = pasting ? source.trim() === '' : url.trim() === ''
  // The forms are noValidate: the browser's check of the url field would block pasting a page source, and the url
  // path validates itself (fetchRecipePage).
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (empty || busy) return
    if (pasting) fromSource()
    else void fromUrl()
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

  const body = (
    <div className="flex flex-col gap-3">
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
          }}
        />
      </div>
      {pasting ? (
        <div className="flex flex-col gap-1.5">
          {blocked && (
            <p className="text-sm text-muted-foreground">
              Öffne die Seite im Browser, kopiere den Seitenquelltext (Strg+U, dann alles markieren) und füge ihn hier
              ein.
            </p>
          )}
          <Label htmlFor="import-source">Seitenquelltext einfügen</Label>
          <Textarea
            id="import-source"
            rows={6}
            maxLength={MAX_SOURCE_LENGTH}
            placeholder={'<html> … <script type="application/ld+json"> … </html>'}
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              setError(null)
            }}
          />
        </div>
      ) : (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="self-start px-0"
          disabled={busy}
          onClick={() => setPasting(true)}
        >
          Stattdessen Seitenquelltext einfügen
        </Button>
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
      {pasting ? 'Übernehmen' : 'Importieren'}
    </Button>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onInteractOutside={onInteractOutside}>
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
      <BottomSheet title={TITLE} description={HINT} onInteractOutside={onInteractOutside}>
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
