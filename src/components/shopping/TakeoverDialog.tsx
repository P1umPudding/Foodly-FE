// „Aus Rezept“ and „Aus dem Plan“ on a list, „Auf Einkaufsliste“ on a recipe (#826) and „Einkaufsliste erstellen“ in the
// planner (#862): where the ingredients come from,
// then always a preview, whose ticked rows go onto the list. The caller keys it per opening.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Alert, AlertDescription, Button, Checkbox, Label, toast } from '@postxl/ui-components'
import { ArrowLeft } from 'lucide-react'
import { foodly } from '../../api'
import type { Group, MealPlanRange, Recipe, ShoppingList, ShoppingListId } from '../../api/protocol'
import { useIngredients, useTags } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useStillOpen } from '../../hooks/useStillOpen'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage } from '../../lib/errorMessage'
import { localISODate, weekRange } from '../../planner/dates'
import type { PlanTarget } from '../../planner/urlState'
import { listFilled } from '../../shopping/createOnce'
import { loadPlanSources, rangeProblem, type PlanSources } from '../../shopping/planSources'
import { sendItems } from '../../shopping/sendItems'
import { chosenFactor, takeoverGroups, type TakeoverRow, type TakeoverSource } from '../../shopping/takeover'
import { AdminFormDialog } from '../admin/AdminFormDialog'
import { PlanSourceFields, RecipeSourceFields } from './TakeoverSourceFields'
import { TakeoverPreview } from './TakeoverPreview'

const TITLES = { recipe: 'Zutaten aus einem Rezept', plan: 'Zutaten aus dem Plan', fixed: 'Auf Einkaufsliste' }

/** The period and plan as set in the dialog; a new list takes its name and owner from them. */
export type TakeoverPlanSource = { range: MealPlanRange; plan: PlanTarget }

export type TakeoverTarget = {
  /** false while the lists load or without a valid name for a new one. */
  ready: boolean
  /** Creating the list broke off: period, plan and list stay until that is settled. */
  unsure?: boolean
  /** The list to send to; creates it if there is none yet. */
  resolve: (source: TakeoverPlanSource) => Promise<ShoppingListId>
  /** Choosing the list; locked once a part of the items is on one. */
  field?: (locked: boolean, source: TakeoverPlanSource) => ReactNode
}

const articles = (n: number) => `${n.toLocaleString('de-DE')} Artikel`

export function TakeoverDialog({
  open,
  onClose,
  source,
  groups = [],
  range: presetRange,
  plan: presetPlan = 'me',
  target,
  onList,
  onListGone,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  /** A given source (the open recipe) goes straight to the preview. */
  source: 'recipe' | 'plan' | TakeoverSource
  groups?: Group[]
  /** The period to start with; without it the rest of this week. */
  range?: MealPlanRange
  plan?: PlanTarget
  target: TakeoverTarget
  /** On the list's own page: shows its newest state. Without it the toast leads to the list. */
  onList?: (list: ShoppingList) => void
  onListGone: (id: ShoppingListId) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const kind = typeof source === 'string' ? source : 'fixed'
  const navigate = useNavigate()
  const { byId: catalog, status: catalogStatus } = useIngredients()
  const { byId: tags } = useTags()
  const stillOpen = useStillOpen(open)

  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const [factor, setFactorState] = useState(1)
  // `load` reads what the size field commits on its way out, before the next render.
  const chosen = useRef(1)
  const setFactor = (next: number) => {
    chosen.current = next
    setFactorState(next)
  }
  const [range, setRange] = useState(() => {
    if (presetRange) return presetRange
    const today = new Date()
    return { from: localISODate(today), to: localISODate(weekRange(today).to) }
  })
  const [plan, setPlan] = useState<PlanTarget>(presetPlan)

  const [loaded, setLoaded] = useState<PlanSources | null>(() =>
    typeof source === 'string' ? null : { sources: [source], planned: 1, noAccess: 0 },
  )
  // „Auch Überlegungen“: off for every newly loaded plan.
  const [withLoose, setWithLoose] = useState(false)
  const shown = loaded?.loose && withLoose ? loaded.loose.all : loaded
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Only what the person changed: the default (all but the pantry) may still change while the catalog loads.
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set())
  // A request broke off: the target stays until that is settled. `ask`: the list changed since, the person decides.
  const [unsure, setUnsure] = useState(false)
  const [ask, setAsk] = useState(false)
  const [sending, setSending] = useState(false)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)

  const preview = useMemo(() => (shown ? takeoverGroups(shown.sources, catalog, tags) : null), [shown, catalog, tags])
  const isTicked = (row: TakeoverRow) => ticks.get(row.key) ?? !row.pantry
  const toSend = (preview ?? []).flatMap((g) => g.rows).filter((row) => isTicked(row) && !sent.has(row.key))

  // The step replaces the focused button; the keyboard goes on in the new one.
  const step = useRef<HTMLDivElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const onOpenAutoFocus = useFocusOnOpen(firstField)
  const onPreview = loaded !== null
  const shownStep = useRef(onPreview)
  useEffect(() => {
    if (shownStep.current === onPreview) return
    shownStep.current = onPreview
    step.current?.focus()
  }, [onPreview])

  // A load answers only the fields it was started with.
  const loads = useRef(0)
  const changeSource = <T,>(set: (v: T) => void) => {
    return (v: T) => {
      set(v)
      loads.current++
      setLoading(false)
      setNotice(null)
      setError(null)
    }
  }
  const load = async () => {
    if (loading) return
    // iOS leaves the focus in a field when a button is tapped; the size counts once the field is left.
    step.current?.querySelector<HTMLElement>('input:focus')?.blur()
    const mine = ++loads.current
    setLoading(true)
    setNotice(null)
    setError(null)
    try {
      let next: PlanSources
      let full: Recipe | null = null
      if (kind === 'recipe') {
        if (!recipe) return
        // The picker's recipes come without their ingredients.
        full = await foodly.getRecipe(recipe.id, { opened: false })
        next = {
          sources: [{ recipe: full, factor: chosenFactor(chosen.current, recipe.sizeNumber, full.sizeNumber) }],
          planned: 1,
          noAccess: 0,
        }
      } else next = await loadPlanSources(range, plan)
      if (mine !== loads.current || !stillOpen.current) return
      const all = next.loose?.all ?? next
      const problem = nothingToTake(kind, all, takeoverGroups(all.sources, catalog, tags).length === 0)
      if (problem) setNotice(problem)
      else {
        setTicks(new Map())
        setWithLoose(false)
        setLoaded(next)
        // Going back shows the recipe as it is now, with the size the preview was made for.
        if (full) {
          setRecipe(full)
          setFactor(next.sources[0].factor)
        }
      }
    } catch (e) {
      if (mine === loads.current) setError(errorMessage(e, 'Laden fehlgeschlagen'))
    } finally {
      if (mine === loads.current) setLoading(false)
    }
  }

  const send = async () => {
    if (inFlight.current || toSend.length === 0) return
    inFlight.current = true
    setSending(true)
    setError(null)
    const confirmed = ask
    setAsk(false)
    const report = (message: string) => {
      if (stillOpen.current) setError(message)
      else toast.error(message)
    }
    try {
      const listId = await target.resolve({ range, plan })
      const result = await sendItems(
        listId,
        toSend.map((row) => row.input),
        { confirmed, rest: sent.size > 0 },
      )
      const added = sent.size + result.added
      // Also after a failure: the page then shows what the person has to judge.
      if (result.list) onList?.(result.list)
      if (result.status === 'done') {
        if (result.list) listFilled(result.list)
        // On the list's own page there is nothing to go to, unless the person has left it meanwhile.
        const here = onList !== undefined && stillOpen.current
        toast.success(
          `${articles(added)} hinzugefügt`,
          here ? undefined : { action: { label: 'Ansehen', onClick: () => void navigate(`/shopping/${listId}`) } },
        )
        onClose()
        return
      }
      if (result.reason === 'gone') {
        // Whatever was on it is gone with it.
        setSent(new Set())
        setUnsure(false)
        report(result.message)
        onListGone(listId)
        return
      }
      setSent(new Set([...sent, ...toSend.slice(0, result.added).map((row) => row.key)]))
      setUnsure(result.reason === 'unsure' || result.reason === 'changed')
      setAsk(result.reason === 'changed')
      const partly = added > 0 ? `${added} von ${articles(sent.size + toSend.length)}n sind schon hinzugefügt. ` : ''
      report(partly + result.message)
    } catch (e) {
      report(errorMessage(e, 'Hinzufügen fehlgeschlagen'))
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  const locked = sending || sent.size > 0 || unsure || target.unsure === true
  const sourceReady = kind === 'recipe' ? recipe !== null : rangeProblem(range) === null

  const { leaving, leave } = useSlideOut()

  return (
    <AdminFormDialog
      open={open && !leaving}
      onClose={() => leave(onClose)}
      title={TITLES[kind]}
      description="Zutaten auswählen und auf die Einkaufsliste setzen"
      submitLabel={
        !onPreview
          ? loading
            ? 'Wird geladen …'
            : 'Weiter'
          : ask
            ? 'Trotzdem hinzufügen'
            : `${articles(toSend.length)} hinzufügen`
      }
      submitDisabled={onPreview ? toSend.length === 0 || !target.ready : loading || !sourceReady}
      offlineHint="Zutaten übernehmen ist offline nicht möglich."
      pending={sending}
      error={ask ? null : error}
      onSubmit={() => void (onPreview ? send() : load())}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div
        ref={step}
        tabIndex={-1}
        role="group"
        aria-label={onPreview ? 'Vorschau' : 'Auswahl'}
        className="flex min-h-0 flex-col gap-4 outline-none"
      >
        {preview ? (
          <>
            {kind !== 'fixed' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                className="gap-1.5 self-start touch:h-10"
                onClick={() => {
                  setLoaded(null)
                  setError(null)
                }}
              >
                <ArrowLeft aria-hidden className="size-4" />
                {kind === 'recipe' ? 'Anderes Rezept' : 'Anderer Zeitraum'}
              </Button>
            )}
            {target.field?.(locked, { range, plan })}
            {loaded?.loose && (
              <LooseCheckbox
                count={loaded.loose.count}
                checked={withLoose}
                disabled={locked}
                onChange={() => setWithLoose(!withLoose)}
              />
            )}
            {preview.length === 0 && !loaded?.loose && <p className="text-sm">Dieses Rezept hat keine Zutaten.</p>}
            <TakeoverPreview
              groups={preview}
              isTicked={isTicked}
              sent={sent}
              disabled={sending}
              onToggle={(row) => setTicks(new Map(ticks).set(row.key, !isTicked(row)))}
            />
            {catalogStatus === 'error' && (
              <p className="text-sm text-muted-foreground">
                Der Zutatenkatalog fehlt gerade, deshalb sind Vorräte nicht vorab abgewählt.
              </p>
            )}
            {shown !== null && shown.noAccess > 0 && (
              <p className="text-sm text-muted-foreground">{noAccessText(shown.noAccess)}</p>
            )}
          </>
        ) : kind === 'recipe' ? (
          <RecipeSourceFields
            recipe={recipe}
            onRecipe={changeSource((next: Recipe) => {
              setRecipe(next)
              setFactor(next.id === recipe?.id ? chosenFactor(factor, recipe.sizeNumber, next.sizeNumber) : 1)
            })}
            factor={factor}
            onFactor={changeSource(setFactor)}
            loading={loading}
            searchRef={firstField}
          />
        ) : (
          <>
            <PlanSourceFields
              range={range}
              onRange={changeSource(setRange)}
              plan={plan}
              onPlan={changeSource(setPlan)}
              groups={groups}
              firstRef={firstField}
            />
            {target.field?.(false, { range, plan })}
          </>
        )}
        <p role="status" className="text-sm empty:hidden">
          {loaded?.loose && preview?.length === 0 ? onlyLooseText(loaded.planned) : notice}
        </p>
        {ask && error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription className="flex flex-col items-start gap-2">
              {error}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="touch:h-10"
                onClick={() => {
                  onClose()
                  if (!onList) void target.resolve({ range, plan }).then((id) => navigate(`/shopping/${id}`))
                }}
              >
                Liste ansehen
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </AdminFormDialog>
  )
}

const onlyLooseText = (planned: number) =>
  planned === 0
    ? 'In diesem Zeitraum sind nur Überlegungen geplant.'
    : 'Außer Überlegungen ist in diesem Zeitraum kein Rezept mit Zutaten geplant.'

function LooseCheckbox({
  count,
  ...box
}: {
  count: number
  checked: boolean
  disabled: boolean
  onChange: () => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-3 px-1">
      <Checkbox id={id} {...box} checkIcon="check" className="shrink-0 gap-0" />
      <Label
        htmlFor={id}
        className="flex min-h-9 flex-1 cursor-pointer items-center text-sm font-normal touch:min-h-11"
      >
        Auch Überlegungen ({count})
      </Label>
    </div>
  )
}

const noAccessText = (n: number) =>
  n === 1
    ? 'Ein Rezept fehlt, weil du keinen Zugriff darauf hast.'
    : `${n} Rezepte fehlen, weil du keinen Zugriff darauf hast.`

function nothingToTake(kind: 'recipe' | 'plan' | 'fixed', { planned, sources, noAccess }: PlanSources, empty: boolean) {
  if (!empty) return null
  if (kind === 'recipe') return 'Dieses Rezept hat keine Zutaten.'
  if (planned === 0) return 'In diesem Zeitraum ist nichts geplant.'
  if (sources.length === 0 && noAccess === 0) return 'In diesem Zeitraum sind nur Freitexte geplant, keine Rezepte.'
  return [sources.length > 0 && 'Die geplanten Rezepte haben keine Zutaten.', noAccess > 0 && noAccessText(noAccess)]
    .filter(Boolean)
    .join(' ')
}
