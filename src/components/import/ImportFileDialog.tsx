// „Rezepte importieren“ (#647): recipes from a file, our own export or schema.org. One recipe becomes a draft in the
// editor behind this dialog; several are picked from a list and created right here. A Dialog on the desktop, a bottom
// sheet on the phone. Loaded lazily: it brings the ZIP library.
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Progress,
  Spinner,
  toast,
} from '@postxl/ui-components'
import { FileUp } from 'lucide-react'
import { foodly } from '../../api'
import { useCurrentUserId, useIngredients, useTags } from '../../catalog/CatalogProvider'
import type { ImportedDraft } from '../../editor/imported'
import { useDisconnected } from '../../hooks/useOffline'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useRequest } from '../../hooks/useRequest'
import { useSlideOut } from '../../hooks/useSlideOut'
import { importRecipes, OFFLINE_TEXT, type ImportOutcome } from '../../import/importRecipes'
import { readRecipeFile, type FileRecipe } from '../../import/recipeFile'
import { plainTagText } from '../../lib/tagTokens'
import { isNative } from '../../native/platform'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { FilterCheckRow } from '../list/filters/FilterCheckRow'
import { ErrorState } from '../StateCard'
import { TagText } from '../TagText'

const TITLE = 'Rezepte importieren'
const DESCRIPTION =
  'Aus einem Foodly-Export (ZIP) oder aus einer anderen Rezept-App (schema.org als JSON, ZIP oder HTML).'

const recipesText = (n: number) => (n === 1 ? '1 Rezept' : `${n} Rezepte`)
const imagesText = (n: number) => (n === 1 ? '1 Bild' : `${n} Bilder`)
const ratingsText = (n: number) => (n === 1 ? '1 Bewertung' : `${n} Bewertungen`)
const imageCount = (recipe: FileRecipe) => recipe.images.length + (recipe.imageUrl === null ? 0 : 1)

type Row = { recipe: FileRecipe; error?: string }
type Run = { done: number; total: number; stopping: boolean }

export function ImportFileDialog({
  onClose,
  onImported,
  onFinished,
}: {
  /** Cancelled, nothing was created. */
  onClose: () => void
  /** The file held one recipe: it goes on as a draft. */
  onImported: (imported: ImportedDraft) => void
  /** Closed after recipes were created. */
  onFinished: () => void
}) {
  const isDesktop = useIsDesktop()
  const disconnected = useDisconnected()
  const { byId: tagsById, status: tagsStatus, retry: retryTags, add: addTag, refresh: refreshTags } = useTags()
  const { byId: ingredientsById, status: ingredientsStatus, retry: retryIngredients } = useIngredients()
  // Without them every ingredient would become plain text and every tag a new one.
  const catalogFailed = tagsStatus === 'error' || ingredientsStatus === 'error'
  const catalogReady = tagsStatus === 'ready' && ingredientsStatus === 'ready'
  const me = useCurrentUserId()
  const inputId = useId()
  const reasonId = useId()

  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<FileRecipe>>(new Set())
  const [run, setRun] = useState<Run | null>(null)
  // Over all attempts of this opening.
  const [created, setCreated] = useState(0)
  const [missingRatings, setMissingRatings] = useState(0)
  const [summary, setSummary] = useState<string | null>(null)
  const running = useRef<AbortController | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      running.current?.abort()
    }
  }, [])
  const busy = run !== null
  useEffect(() => {
    if (!busy) return
    const hold = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', hold)
    return () => window.removeEventListener('beforeunload', hold)
  }, [busy])

  // Each step takes away the control that led to it; without this the focus would fall back to the whole dialog.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (rows !== null) form.current?.querySelector<HTMLElement>(busy ? '[data-cancel]' : '[type=submit]')?.focus()
  }, [rows, busy])

  // Loaded again after each attempt, so what it created counts too. Without the list only the hint is missing.
  const reviewing = rows !== null
  const existing = useRequest(
    () => (reviewing ? foodly.listRecipesForExport() : Promise.resolve([])),
    [reviewing, created, disconnected],
  )
  const titleKey = (name: string) => plainTagText(name, tagsById).trim().toLowerCase()
  const titles = new Set((existing.data ?? []).map((r) => titleKey(r.name)))

  const catalog = () => ({
    tags: Object.values(tagsById).filter((t) => t !== undefined),
    ingredients: Object.values(ingredientsById).filter((i) => i !== undefined),
    me,
  })

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so choosing the same file again still fires a change.
    e.target.value = ''
    if (!file) return
    setError(null)
    setReading(true)
    try {
      const recipes = await readRecipeFile(file)
      if (!alive.current) return
      if (recipes.length === 1) {
        const [recipe] = recipes
        const imported = recipe.toImport(catalog())
        // Known at once, like a tag created in the editor: its texts show them, and the save reloads the tags.
        for (const id of imported.draft.tags ?? []) addTag(id)
        onImported({
          ...imported,
          photos: recipe.images,
          ...(recipe.imageUrl !== null && { imageUrl: recipe.imageUrl }),
        })
        onClose()
        return
      }
      setRows(recipes.map((recipe) => ({ recipe })))
      setPicked(new Set(recipes))
    } catch (err) {
      const known = err instanceof Error && err.name === 'RecipeFileError'
      if (alive.current) setError(known ? err.message : 'Die Datei konnte nicht gelesen werden.')
    } finally {
      if (alive.current) setReading(false)
    }
  }

  const chosen = (rows ?? []).map((row) => row.recipe).filter((recipe) => picked.has(recipe))
  const canImport = !disconnected && catalogReady && chosen.length > 0 && !busy

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!canImport || running.current) return
    const controller = new AbortController()
    running.current = controller
    setSummary(null)
    setRun({ done: 0, total: chosen.length, stopping: false })
    const outcome = await importRecipes({
      recipes: chosen,
      catalog: catalog(),
      target: { ...foodly, createRecipe: foodly.createRecipeOnline },
      isOffline: () => navigator.onLine === false || foodly.offline.isOffline(),
      onProgress: (done) => {
        if (alive.current) setRun((r) => r && { ...r, done })
      },
      signal: controller.signal,
    })
    running.current = null
    // New tags are the server's now, with their counts.
    if (outcome.imported > 0) refreshTags()
    const ratings = missingRatings + outcome.missingRatings
    const complete = outcome.failed.length === 0 && outcome.remaining.length === 0
    if (!alive.current) {
      // Left by the browser's Back: nothing else tells what was created.
      if (complete) report(created + outcome.imported, outcome.missingImages, ratings)
      else toast.warning('Import abgebrochen', { description: summaryText(outcome) })
      return
    }
    setRun(null)
    if (complete) {
      report(created + outcome.imported, outcome.missingImages, ratings)
      onFinished()
      return
    }
    const left: Row[] = [
      ...outcome.failed.map(({ recipe, message }) => ({ recipe, error: message })),
      ...outcome.remaining.map((recipe) => ({ recipe })),
    ]
    setCreated(created + outcome.imported)
    setMissingRatings(ratings)
    setRows(left)
    setPicked(new Set(left.map((row) => row.recipe)))
    setSummary(summaryText(outcome))
  }

  const stop = () => {
    running.current?.abort()
    setRun((r) => r && { ...r, stopping: true })
  }
  const close = () => (created > 0 ? onFinished() : onClose())
  const { leaving, leave } = useSlideOut()
  const dismiss = () => {
    // A file still being read must not reach the editor while the sheet slides out.
    alive.current = false
    leave(close)
  }
  // Escape or a tap outside during the import stops it but keeps the dialog: it says what was created.
  const onOpenChange = (next: boolean) => {
    if (next) return
    if (busy) stop()
    else dismiss()
  }
  const onInteractOutside = (e: Event) => {
    if (reviewing) e.preventDefault()
  }

  const failed = (rows ?? []).some((row) => row.error !== undefined)
  const submitLabel = failed
    ? 'Erneut versuchen'
    : rows !== null && chosen.length === rows.length
      ? 'Alle importieren'
      : `${chosen.length} importieren`

  const picker = (
    <div className="flex flex-col items-start gap-2">
      {/* No `accept` in the app: Android files .json and .zip under differing types and would grey them out. */}
      {/* eslint-disable-next-line no-restricted-syntax -- native file picker, @postxl/ui-components has no file input */}
      <input
        id={inputId}
        type="file"
        accept={isNative() ? undefined : '.zip,.json,.html,.htm'}
        className="peer sr-only"
        disabled={reading || disconnected || !catalogReady}
        aria-describedby={disconnected ? reasonId : undefined}
        onChange={(e) => void onFile(e)}
      />
      {/* The input is the focus and disabled target: the label shows both for it. */}
      <Button
        asChild
        variant="outline"
        className="touch:h-10 peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50"
      >
        <label htmlFor={inputId}>
          <FileUp aria-hidden />
          Datei auswählen
        </label>
      </Button>
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground empty:hidden">
        {reading && (
          <>
            <Spinner className="size-4" />
            Datei wird gelesen …
          </>
        )}
      </p>
    </div>
  )

  const fields = run ? (
    <div className="flex flex-col gap-2 py-2">
      <Progress value={(run.done / run.total) * 100} />
      <p role="status" className="text-sm text-muted-foreground tabular-nums">
        {run.stopping ? 'Wird abgebrochen …' : `${run.done} von ${run.total} Rezepten`}
      </p>
    </div>
  ) : (
    <div className="flex min-w-0 flex-col gap-3">
      {summary && (
        <Alert role="alert">
          <AlertDescription>{summary}</AlertDescription>
        </Alert>
      )}
      {rows === null ? picker : <Checklist rows={rows} picked={picked} onChange={setPicked} exists={exists} />}
      {catalogFailed && !disconnected && (
        <ErrorState
          compact
          title="Tags und Zutaten konnten nicht geladen werden"
          description="Ohne sie lässt sich nichts importieren."
          onRetry={() => {
            if (tagsStatus === 'error') retryTags()
            if (ingredientsStatus === 'error') retryIngredients()
          }}
        />
      )}
      {disconnected && (
        <p id={reasonId} className="text-sm text-muted-foreground">
          {OFFLINE_TEXT}
        </p>
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
  function exists(recipe: FileRecipe) {
    return titles.has(titleKey(recipe.name))
  }

  const buttons = (
    <>
      <Button
        type="button"
        variant="outline"
        data-cancel
        className="touch:h-10"
        aria-disabled={run?.stopping || undefined}
        onClick={busy ? stop : dismiss}
      >
        {created > 0 && !busy ? 'Fertig' : 'Abbrechen'}
      </Button>
      {reviewing && !busy && (
        // aria-disabled, not disabled: the button stays focusable, so its reason is read out.
        <Button
          type="submit"
          aria-disabled={!canImport || undefined}
          aria-describedby={disconnected ? reasonId : undefined}
          className="touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
        >
          {submitLabel}
        </Button>
      )}
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onInteractOutside={onInteractOutside} className="sm:max-w-md">
          <form ref={form} onSubmit={(e) => void start(e)} className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className={reviewing ? 'sr-only' : undefined}>{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>{buttons}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    // While choosing what to import only the grip drags it, as a tap beside it is ignored then, too.
    <BottomSheetRoot open={!leaving} onOpenChange={onOpenChange} handleOnly={reviewing}>
      <BottomSheet title={TITLE} description={DESCRIPTION} onInteractOutside={onInteractOutside}>
        <form ref={form} onSubmit={(e) => void start(e)} className="flex min-w-0 flex-col gap-4">
          {/* Visible copy of the sheet's sr-only description, hidden from screen readers so it isn't read twice. */}
          {!reviewing && (
            <p aria-hidden className="text-sm text-muted-foreground">
              {DESCRIPTION}
            </p>
          )}
          {fields}
          <div className="flex justify-end gap-2">{buttons}</div>
        </form>
      </BottomSheet>
    </BottomSheetRoot>
  )
}

const missingText = (images: number, ratings: number) =>
  [images > 0 && imagesText(images), ratings > 0 && ratingsText(ratings)]
    .filter((part) => part !== false)
    .map((part) => `${part} ${part.startsWith('1 ') ? 'konnte' : 'konnten'} nicht übernommen werden.`)
    .join(' ')

function report(imported: number, missingImages: number, missingRatings: number) {
  const title = `${recipesText(imported)} importiert`
  const missing = missingText(missingImages, missingRatings)
  if (missing === '') toast.success(title)
  else toast.warning(title, { description: missing })
}

function summaryText({ imported, failed, remaining, missingImages, missingRatings }: ImportOutcome): string {
  const missing = missingText(missingImages, missingRatings)
  const counts = [
    `${recipesText(imported)} importiert`,
    failed.length > 0 && `${failed.length} fehlgeschlagen`,
    remaining.length > 0 && `${remaining.length} noch offen`,
  ].filter((part) => part !== false)
  return `${counts.join(', ')}.${missing && ` ${missing}`}`
}

function Checklist({
  rows,
  picked,
  onChange,
  exists,
}: {
  rows: readonly Row[]
  picked: ReadonlySet<FileRecipe>
  onChange: (picked: ReadonlySet<FileRecipe>) => void
  exists: (recipe: FileRecipe) => boolean
}) {
  const toggle = (recipe: FileRecipe) => {
    const next = new Set(picked)
    if (!next.delete(recipe)) next.add(recipe)
    onChange(next)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-1">
        <p role="status" className="flex-1 text-sm text-muted-foreground tabular-nums">
          {picked.size} von {rows.length} ausgewählt
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="touch:h-10"
          onClick={() => onChange(new Set(rows.map((row) => row.recipe)))}
        >
          Alle
        </Button>
        <Button type="button" variant="ghost" size="sm" className="touch:h-10" onClick={() => onChange(new Set())}>
          Keine
        </Button>
      </div>
      <div
        role="group"
        aria-label="Rezepte"
        className="max-h-[50vh] min-h-24 overflow-y-auto rounded-md border border-divider p-1"
      >
        {rows.map(({ recipe, error }, i) => (
          <FilterCheckRow key={i} checked={picked.has(recipe)} onToggle={() => toggle(recipe)}>
            {/* One child: the row's label lays its children out side by side. */}
            <span className="block min-w-0 flex-1">
              <span className="block truncate">
                <TagText value={recipe.name} />
              </span>
              <span className="block text-xs text-muted-foreground">
                {[imageCount(recipe) > 0 && imagesText(imageCount(recipe)), exists(recipe) && 'Titel schon vorhanden']
                  .filter((part) => part !== false)
                  .join(' · ')}
              </span>
              {error !== undefined && <span className="block text-xs text-destructive">{error}</span>}
            </span>
          </FilterCheckRow>
        ))}
      </div>
    </div>
  )
}
