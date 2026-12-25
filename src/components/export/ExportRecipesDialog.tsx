// „Rezepte exportieren“ (#646): which recipes, with or without images, in which format. From the profile and, with one
// recipe picked, from the recipe's ⋯ menu. A Dialog on the desktop, a bottom sheet on the phone. Loaded lazily: it
// brings the ZIP library.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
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
  toast,
} from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Recipe, RecipeId } from '../../api/protocol'
import { useCurrentUserId, useIngredients, useTags } from '../../catalog/CatalogProvider'
import { exportRecipes, type ExportFormat, type ExportProgress, type ExportResult } from '../../export/exportRecipes'
import { selectedIds, type ExportSelection } from '../../export/selection'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useDisconnected } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage, userErrorText } from '../../lib/errorMessage'
import { saveFile } from '../../lib/saveFile'
import { matchesSearch } from '../../list/search'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { FilterCheckRow } from '../list/filters/FilterCheckRow'
import { SearchInput } from '../list/SearchInput'
import { Segment } from '../list/Segment'
import { Field } from '../planner/PlanEntryDialog'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import { TagText } from '../TagText'
import { TouchSwitch } from '../TouchSwitch'

const TITLE = 'Rezepte exportieren'
const DESCRIPTION = 'Rezepte als Datei speichern oder weitergeben'
const SEGMENT_ITEM = 'h-8 touch:h-10'

const SELECTIONS: { value: ExportSelection; label: string }[] = [
  { value: 'own', label: 'Eigene' },
  { value: 'all', label: 'Mit geteilten' },
  { value: 'picked', label: 'Bestimmte' },
]
const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: 'foodly', label: 'Foodly' },
  { value: 'schema', label: 'schema.org' },
]
const FORMAT_HINTS: Record<ExportFormat, string> = {
  foodly:
    'Vollständig, zur Sicherung und für andere Foodly-Nutzer. Freigaben und Bewertungen anderer sind nicht dabei.',
  schema: 'Für andere Rezept-Apps. Nicht alles lässt sich übertragen, z. B. die Aufteilung der Zutaten auf Abschnitte.',
}

const recipesText = (n: number) => (n === 1 ? '1 Rezept' : `${n} Rezepte`)

export function ExportRecipesDialog({
  recipe,
  onClose,
  onCloseAutoFocus,
}: {
  /** Picked from the start (the ⋯ menu's recipe). */
  recipe?: Recipe
  onClose: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const disconnected = useDisconnected()
  const userId = useCurrentUserId()
  const { byId: tags } = useTags()
  const { byId: ingredients } = useIngredients()
  const reasonId = useId()
  const imagesId = useId()

  const [selection, setSelection] = useState<ExportSelection>(recipe ? 'picked' : 'own')
  const [picked, setPicked] = useState<ReadonlySet<RecipeId>>(() => new Set(recipe ? [recipe.id] : []))
  const [images, setImages] = useState(true)
  const [format, setFormat] = useState<ExportFormat>('foodly')
  const [progress, setProgress] = useState<ExportProgress | 'saving' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => running.current?.abort()
  }, [])

  // Again once the network is back: the first attempt failed without it.
  const list = useRequest(() => foodly.listRecipesForExport(), [disconnected])
  // The ⋯ menu's recipe first: checked somewhere down the list, nobody would see it.
  const all = list.data ?? []
  const recipes = recipe ? [...all.filter((r) => r.id === recipe.id), ...all.filter((r) => r.id !== recipe.id)] : all
  const ids = selectedIds(selection, recipes, picked, userId)
  const listed = selection === 'picked' || list.status === 'ready'

  const reason = disconnected
    ? 'Exportieren geht nur mit Internetverbindung.'
    : listed && ids.length === 0
      ? selection === 'picked'
        ? 'Wähle mindestens ein Rezept.'
        : 'Es gibt keine Rezepte zum Exportieren.'
      : null
  const canExport = reason === null && listed && progress === null

  const cancel = () => {
    running.current?.abort()
    running.current = null
    setProgress(null)
  }

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!canExport || running.current) return
    const run = new AbortController()
    running.current = run
    setError(null)
    setProgress({ phase: 'recipes', done: 0, total: ids.length })
    try {
      const result = await exportRecipes({
        ids,
        format,
        images,
        catalog: { tags, ingredients },
        userId,
        source: { getRecipe: foodly.getRecipeForExport, getImage: foodly.getRecipeImage },
        onProgress: (p) => {
          if (!run.signal.aborted) setProgress(p)
        },
        signal: run.signal,
      })
      if (run.signal.aborted) return
      if (result.recipes === 0) throw new Error('Auf diese Rezepte hast du keinen Zugriff mehr.')
      setProgress('saving')
      const saved = await saveFile(result.file, result.name, TITLE, run.signal)
      if (run.signal.aborted || !saved) return
      report(result)
      onClose()
    } catch (err) {
      if (!run.signal.aborted) setError(errorMessage(err, 'Export fehlgeschlagen'))
    } finally {
      if (running.current === run) {
        running.current = null
        setProgress(null)
      }
    }
  }

  const { leaving, leave } = useSlideOut()
  // Escape or a tap outside during the export stops it but keeps the form, so nothing is lost by accident.
  const onOpenChange = (next: boolean) => {
    if (next) return
    if (progress) cancel()
    else leave(onClose)
  }

  const fields = progress ? (
    <ExportProgressView progress={progress} />
  ) : (
    <div className="flex min-w-0 flex-col gap-4">
      <Field label="Auswahl">
        <Segment
          aria-label="Auswahl"
          value={selection}
          onChange={setSelection}
          withLabels
          full
          itemClassName={SEGMENT_ITEM}
          options={SELECTIONS}
        />
        {selection !== 'picked' && list.status === 'ready' && (
          <p className="text-sm text-muted-foreground tabular-nums">{recipesText(ids.length)}</p>
        )}
        {list.status === 'loading' && (
          <div data-testid="export-skeleton" className="flex flex-col gap-2 py-1">
            <Skeleton className="h-4 w-1/3" />
          </div>
        )}
        {list.status === 'error' && !disconnected && (
          <ErrorState
            compact
            title="Rezepte konnten nicht geladen werden"
            description={userErrorText(list.error)}
            onRetry={list.reload}
          />
        )}
        {selection === 'picked' && list.status === 'ready' && (
          <RecipeChecklist recipes={recipes} picked={picked} onChange={setPicked} />
        )}
      </Field>
      <div className="flex items-center justify-between gap-3">
        <span id={imagesId} className="text-sm font-medium">
          Bilder mit exportieren
        </span>
        <TouchSwitch checked={images} onCheckedChange={setImages} aria-labelledby={imagesId} />
      </div>
      <Field label="Format">
        <Segment
          aria-label="Format"
          value={format}
          onChange={setFormat}
          withLabels
          full
          itemClassName={SEGMENT_ITEM}
          options={FORMATS}
        />
        <p className="text-sm text-muted-foreground">{FORMAT_HINTS[format]}</p>
      </Field>
      {reason && (
        <p id={reasonId} className="text-sm text-muted-foreground">
          {reason}
        </p>
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )

  const buttons = (
    <>
      <Button type="button" variant="outline" className="touch:h-10" onClick={progress ? cancel : () => leave(onClose)}>
        Abbrechen
      </Button>
      {!progress && (
        // aria-disabled, not disabled: the button stays focusable, so its reason is read out.
        <Button
          type="submit"
          aria-disabled={!canExport || undefined}
          aria-describedby={reason ? reasonId : undefined}
          className="touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
        >
          Exportieren
        </Button>
      )}
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus} className="sm:max-w-md">
          <form onSubmit={(e) => void start(e)} className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>{buttons}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <BottomSheetRoot open={!leaving} onOpenChange={onOpenChange}>
      <BottomSheet title={TITLE} description={DESCRIPTION} onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={(e) => void start(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">{buttons}</div>
        </form>
      </BottomSheet>
    </BottomSheetRoot>
  )
}

function report({ recipes, skippedRecipes, missingImages }: ExportResult) {
  const missing = [
    skippedRecipes > 0 && `${recipesText(skippedRecipes)} ohne Zugriff übersprungen`,
    missingImages > 0 && (missingImages === 1 ? '1 Bild nicht gefunden' : `${missingImages} Bilder nicht gefunden`),
  ].filter((part) => part !== false)
  const title = `${recipesText(recipes)} exportiert`
  if (missing.length === 0) toast.success(title)
  else toast.warning(title, { description: `${missing.join(', ')}.` })
}

function ExportProgressView({ progress }: { progress: ExportProgress | 'saving' }) {
  const { phase, done, total } = progress === 'saving' ? { phase: progress, done: 1, total: 1 } : progress
  return (
    <div className="flex flex-col gap-2 py-2">
      <Progress value={total === 0 ? 0 : (done / total) * 100} />
      <p role="status" className="text-sm text-muted-foreground tabular-nums">
        {phase === 'saving'
          ? 'Datei wird gespeichert …'
          : `${done} von ${total} ${phase === 'recipes' ? 'Rezepten' : 'Bildern'}`}
      </p>
    </div>
  )
}

function RecipeChecklist({
  recipes,
  picked,
  onChange,
}: {
  recipes: readonly Recipe[]
  picked: ReadonlySet<RecipeId>
  onChange: (picked: ReadonlySet<RecipeId>) => void
}) {
  const [query, setQuery] = useState('')
  const shown = recipes.filter((r) => matchesSearch(r, query))
  const set = (ids: readonly RecipeId[], on: boolean) => {
    const next = new Set(picked)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    onChange(next)
  }
  const shownIds = shown.map((r) => r.id)

  return (
    <div
      className="flex min-w-0 flex-col gap-2"
      // Enter in the search must not start the export.
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
      }}
    >
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Rezept suchen"
        label="Rezept suchen"
        clearLabel="Suche leeren"
      />
      <div className="flex items-center gap-1">
        <p role="status" className="flex-1 text-sm text-muted-foreground tabular-nums">
          {picked.size} ausgewählt
        </p>
        {/* With a search they apply to its hits only. */}
        <Button type="button" variant="ghost" size="sm" className="touch:h-10" onClick={() => set(shownIds, true)}>
          Alle
        </Button>
        <Button type="button" variant="ghost" size="sm" className="touch:h-10" onClick={() => set(shownIds, false)}>
          Keine
        </Button>
      </div>
      <div
        role="group"
        aria-label="Rezepte"
        className="max-h-60 min-h-24 phone:max-h-44 overflow-y-auto rounded-md border border-divider p-1"
      >
        {shown.length === 0 && (
          <p className="p-2 text-sm text-muted-foreground">
            {query.trim() ? `Nichts gefunden für „${query.trim()}“` : 'Keine Rezepte'}
          </p>
        )}
        {shown.map((r) => (
          <FilterCheckRow key={r.id} checked={picked.has(r.id)} onToggle={() => set([r.id], !picked.has(r.id))}>
            <span className="block truncate">
              <TagText value={r.name} />
            </span>
          </FilterCheckRow>
        ))}
      </div>
    </div>
  )
}
