// "Aus URL importieren" (#358): a recipe page's schema.org/Recipe becomes the new draft. Most sites block a direct fetch
// from the browser (CORS), so pasting the page source is the second way in: a switcher picks either (#403), and a
// refusal switches to pasting by itself. A QR code can fill the address too (#405). A Dialog on the desktop, a bottom
// sheet on the phone, like PasteIngredientsDialog. The caller keys it per opening.
import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
  SheetClose,
  Spinner,
  Textarea,
} from '@postxl/ui-components'
import { QrCode, RotateCcw } from 'lucide-react'
import { Link } from 'react-router'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { foodly } from '../../api'
import { useIngredients, useTags } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSlideOut } from '../../hooks/useSlideOut'
import { extractRecipe, MAX_SOURCE_LENGTH, NoRecipeError } from '../../import/jsonLd'
import { importedFromRecipe, type ImportedDraft } from '../../editor/imported'
import type { ImportErrorKind } from '../../api/importPage'
import { isNative } from '../../native/platform'
import { openExternal } from '../../native/openExternal'
import { errorMessage } from '../../lib/errorMessage'

const SOURCE_FIELD_CLASS = 'field-sizing-fixed max-h-[40vh] min-w-0 resize-y overflow-y-auto wrap-break-word'

// Only loaded when someone scans: the scanner and its decoder stay out of the editor's chunk.
const QrScanner = lazy(() => import('./QrScanner').then((m) => ({ default: m.QrScanner })))
const CAMERA_FAILED = 'Die Kamera ließ sich nicht öffnen.'

const TITLE = 'Aus URL importieren'
// Any public page that embeds a schema.org Recipe works (#538); the site names are examples, there is no list.
const HINT =
  'Funktioniert mit den meisten Rezeptseiten, z. B. Chefkoch, Lecker und vielen Food-Blogs. Übernimmt Titel, Zutaten, Schritte, Zeiten und Nährwerte. Bitte danach prüfen.'
const LINK_CLASS = 'rounded-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring'

type Mode = 'url' | 'source'
const MODES: { value: Mode; label: string }[] = [
  { value: 'url', label: 'Adresse' },
  { value: 'source', label: 'Quelltext einfügen' },
]

// Lives in the lazily loaded importPage module, so it is recognised by name rather than by instanceof.
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '')

const importErrorKind = (e: unknown): ImportErrorKind | null =>
  e instanceof Error && e.name === 'ImportError' ? (e as Error & { kind: ImportErrorKind }).kind : null

export function ImportRecipeDialog({
  open,
  onClose,
  onImported,
  initialUrl,
}: {
  open: boolean
  onClose: () => void
  onImported: (imported: ImportedDraft) => void
  // A link shared to Foodly (#645): filled in and fetched right away, as if typed and sent.
  initialUrl?: string
}) {
  const isDesktop = useIsDesktop()
  const { byId: tagsById } = useTags()
  const { byId: ingredientsById } = useIngredients()
  const [url, setUrl] = useState(initialUrl ?? '')
  const [mode, setMode] = useState<Mode>('url')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  // No machine-readable recipe points on to the photo import (#538). A pasted text may just be the wrong one, so it
  // isn't blamed on the page.
  const [error, setError] = useState<{ text: string; noRecipeIn: Mode | null } | null>(null)
  const fail = (e: unknown, from: Mode) =>
    setError({ text: errorMessage(e, 'Import fehlgeschlagen.'), noRecipeIn: e instanceof NoRecipeError ? from : null })
  // The address the browser refused (mock mode) or the server couldn't fetch (REST mode, after the device attempt); the hint and its link stay tied to it
  // until the address changes.
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null)
  const [blockedBy, setBlockedBy] = useState<'browser' | 'server'>('browser')
  // The field to focus once a fetch has ended: the url field was disabled meanwhile, or is gone after a refusal. A new
  // object each time, so a second refusal on the same address moves the focus again.
  const [focusAfterFetch, setFocusAfterFetch] = useState<{ id: string } | null>(null)
  // The live scanner replaces the address field (web and app, #419). In the app its way out is the photo prompt, whose
  // result without a link leaves a hint under the field.
  const [scanning, setScanning] = useState(false)
  const [qrBusy, setQrBusy] = useState(false)
  const [qrHint, setQrHint] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const alive = useRef(true)
  const bodyRef = useRef<HTMLDivElement>(null)
  const hintId = useId()

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      abort.current?.abort()
    }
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

  // The address comes in explicitly: right after a scan the `url` state still holds the old one.
  const fromUrl = async (target = url) => {
    const address = target.trim()
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setError(null)
    try {
      const text = await foodly.fetchRecipePage(address, controller.signal)
      if (controller.signal.aborted) return
      finish(text, address)
    } catch (e) {
      if (controller.signal.aborted) return
      const kind = importErrorKind(e)
      if (kind === 'blocked' || kind === 'unreachable') {
        // Parseable: fetchRecipePage only reports these after it has checked the address.
        setBlockedUrl(address)
        setBlockedBy(kind === 'blocked' ? 'browser' : 'server')
        setMode('source')
        setFocusAfterFetch({ id: 'import-source' })
      } else {
        fail(e, 'url')
        setFocusAfterFetch({ id: 'import-url' })
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null
        setBusy(false)
      }
    }
  }

  // Once per opening; StrictMode's second run aborts the first fetch (the unmount effect above) and starts again.
  const startedFrom = useRef(initialUrl)
  useEffect(() => {
    if (startedFrom.current) void fromUrl(startedFrom.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the link the dialog opened with
  }, [])

  // A scanned link goes straight into the import; a site that refuses the browser leads to pasting, as when typed.
  const importScanned = (link: string) => {
    if (!alive.current) return
    setScanning(false)
    setQrHint(null)
    setUrl(link)
    setBlockedUrl(null)
    void fromUrl(link)
  }

  const scanNatively = async () => {
    let importing = false
    setQrBusy(true)
    setQrHint(null)
    setError(null)
    try {
      const { takeQrPhoto } = await import('../../native/camera')
      const photo = await takeQrPhoto()
      if (!alive.current || photo === null) return
      const qr = await import('../../import/qr')
      let texts: string[] = []
      try {
        texts = await qr.decodeQrFile(photo)
      } catch {
        // Not a readable picture: the same as one without a code.
      }
      if (!alive.current) return
      const link = qr.firstLink(texts)
      if (link !== null) {
        importing = true
        importScanned(link)
      } else setQrHint(texts.length > 0 ? qr.QR_NO_LINK : qr.QR_NOT_FOUND)
    } catch {
      // The plugin's own message is English and technical; the retry right below is what helps.
      if (alive.current) setQrHint(CAMERA_FAILED)
    } finally {
      if (alive.current) {
        setQrBusy(false)
        // Only now, not on the tap that opened the prompt: focusing the field there would flash the keyboard first. An
        // import moves the focus itself.
        if (!importing) setFocusAfterFetch({ id: 'import-url' })
      }
    }
  }

  const scan = () => {
    setError(null)
    setQrHint(null)
    setScanning(true)
  }

  // The scanner has already stopped its camera, which the photo prompt needs.
  const photoInstead = () => {
    setScanning(false)
    void scanNatively()
  }

  // Only a web address becomes the source; anything else in the field leaves the page's own url.
  const typedUrl = /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null

  const fromSource = () => {
    setError(null)
    try {
      finish(source, typedUrl)
    } catch (e) {
      fail(e, 'source')
    }
  }

  const empty = mode === 'source' ? source.trim() === '' : url.trim() === ''
  const qrActive = scanning || qrBusy
  // The forms are noValidate: the browser's check of the url field would block pasting a page source, and the url
  // path validates itself (fetchRecipePage).
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (empty || busy || qrActive) return
    if (mode === 'source') fromSource()
    else void fromUrl()
  }

  // Leaving the address also ends a scan; the scanner's unmount releases the camera.
  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
    setScanning(false)
    setQrHint(null)
  }

  const onOpenAutoFocus = useFocusOnOpen('#import-url')

  const { leaving, leave } = useSlideOut()
  const onOpenChange = (next: boolean) => {
    if (next) return
    abort.current?.abort()
    // The scanner runs until the sheet has slid out; what it still finds no longer counts.
    alive.current = false
    leave(onClose)
  }

  // A stray click next to the dialog or a swipe over its content shouldn't throw away a pasted page or a scan;
  // Abbrechen, Escape and the sheet's grip still close it (closing unmounts the scanner, which stops the camera).
  const atStake = source.trim() !== '' || busy || qrActive
  const onInteractOutside = (e: Event) => {
    if (atStake) e.preventDefault()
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
        disabled={busy || qrBusy}
      />
      {mode === 'url' && scanning ? (
        <Suspense
          fallback={
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              Scanner wird geladen …
            </p>
          }
        >
          <QrScanner
            onLink={importScanned}
            onPhoto={isNative() ? photoInstead : undefined}
            onCancel={() => {
              setScanning(false)
              setFocusAfterFetch({ id: 'import-url' })
            }}
          />
        </Suspense>
      ) : mode === 'url' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="import-url">Webadresse des Rezepts</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="import-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://www.beispiel.de/rezept"
              className="min-w-0 flex-1 basis-56"
              value={url}
              disabled={busy}
              onChange={(e) => {
                setUrl(e.target.value)
                setError(null)
                setBlockedUrl(null)
                setQrHint(null)
              }}
            />
            <Button type="button" variant="outline" disabled={busy || qrBusy} aria-busy={qrBusy} onClick={scan}>
              {qrBusy ? <Spinner className="size-4" /> : <QrCode aria-hidden />}
              QR-Code scannen
            </Button>
          </div>
          {/* Always there, so a screen reader announces the hint when it appears. */}
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            <p role="status" className="text-sm text-muted-foreground empty:hidden">
              {qrHint}
            </p>
            {qrHint !== null && (
              // Only the app's photo prompt leaves a hint, so this retries the photo; the live scan is the button above.
              <Button type="button" variant="ghost" size="sm" disabled={qrBusy} onClick={() => void scanNatively()}>
                <RotateCcw aria-hidden />
                {qrHint === CAMERA_FAILED ? 'Erneut versuchen' : 'Anderes Foto'}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {hint && (
            <p id={hintId} className="text-sm text-muted-foreground">
              {blockedBy === 'browser'
                ? `${hostOf(blockedUrl)} erlaubt keinen Abruf aus dem Browser. In der Foodly-App klappt es direkt. Hier: `
                : `${hostOf(blockedUrl)} konnte von Foodly nicht geladen werden. Versuch es selbst: `}
              {/* A link inside the sentence, like the source link on the recipe page (in the app: in-app browser). */}
              <a
                href={blockedUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={
                  isNative()
                    ? (e) => {
                        e.preventDefault()
                        openExternal(e.currentTarget.href)
                      }
                    : undefined
                }
                className={LINK_CLASS}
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
            // postxl's Textarea grows with its content (`field-sizing-content`): a pasted page source pushed the
            // dialog wide and tall (#785). Fixed size instead: 6 rows, at most 40 % of the screen, scrolls inside,
            // long tokens (JSON, URLs) break.
            className={SOURCE_FIELD_CLASS}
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
          {error.text}
          {error.noRecipeIn !== null && (
            <>
              {' '}
              {error.noRecipeIn === 'url'
                ? 'Diese Seite stellt ihr Rezept nicht maschinenlesbar bereit.'
                : 'Im eingefügten Text steckt kein maschinenlesbares Rezept.'}{' '}
              Du kannst es{' '}
              <Link to="/recipes/new/photo" className={LINK_CLASS}>
                als Foto importieren
              </Link>
              .
            </>
          )}
        </p>
      )}
      {foodly.importFetchesOnDeviceOnly() && (
        <p className="text-xs text-muted-foreground">Demo: Abruf vom Gerät, der Import über den Server folgt.</p>
      )}
    </div>
  )

  const cancel = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <Button asChild variant="outline">
      <Close>Abbrechen</Close>
    </Button>
  )
  const submit = (
    <Button type="submit" disabled={empty || qrActive} aria-busy={busy} className="gap-1.5">
      {busy && <Spinner className="size-4" />}
      Importieren
    </Button>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onOpenAutoFocus={onOpenAutoFocus} onInteractOutside={onInteractOutside}>
          <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-4">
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
    <BottomSheetRoot open={open && !leaving} onOpenChange={onOpenChange} handleOnly={atStake}>
      <BottomSheet
        title={TITLE}
        description={HINT}
        onOpenAutoFocus={onOpenAutoFocus}
        onInteractOutside={onInteractOutside}
      >
        <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-4">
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
    </BottomSheetRoot>
  )
}
