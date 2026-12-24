// Cook mode (/recipes/:id/cook): the recipe step by step, full screen without the shell (#209). The current step lives
// only in state, so a reload starts at step 1 again; App keys the page on the id.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button, Progress, cn } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { Check, ChefHat, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { foodly } from '../api'
import { useCurrentUserId, useTags } from '../catalog/CatalogProvider'
import { CompactToggle } from '../components/CompactToggle'
import { Skeleton } from '../components/Skeleton'
import { EmptyState } from '../components/StateCard'
import { RecipeLoadError } from '../components/recipe/RecipeLoadError'
import { TagText } from '../components/TagText'
import { TriggerButton } from '../components/TriggerButton'
import { MugIcon } from '../components/WakeLockToggle'
import {
  CookIngredientsColumn,
  CookIngredientsSheet,
  hasIngredients,
  useIngredientSheet,
} from '../components/cook/CookIngredients'
import { CookNeed } from '../components/cook/CookNeed'
import { CookNote } from '../components/cook/CookNote'
import { CookStepText } from '../components/cook/CookStepText'
import { InstructionsBar } from '../components/cook/InstructionsBar'
import { WholeInstructions } from '../components/cook/WholeInstructions'
import { plainTagText } from '../lib/tagTokens'
import { openRecipe, useCheckedIngredients } from '../cook/checkedIngredients'
import { focusQuietly, skipQuietFocus } from '../cook/quietFocus'
import { parseSize, sizeOnly, withSize } from '../cook/size'
import { setCookView, useCookView, useTextSize, type CookView } from '../cook/settings'
import { flattenSteps, nextStep, type CookStep } from '../cook/steps'
import { useInstructionsPlace } from '../cook/useInstructionsPlace'
import { useStepSwipe } from '../cook/useStepSwipe'
import { canEdit } from '../editor/access'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useHasAppHistory } from '../hooks/useHasAppHistory'
import { useIsWideDesktop } from '../hooks/useIsDesktop'
import { useRequest } from '../hooks/useRequest'
import { useWakeLock } from '../hooks/useWakeLock'
import { TimerPanel } from '../timers/TimerPanel'
import { useTimerPanel } from '../timers/TimerPanelContext'

// More steps than this and the dots give way to "x / y".
const MAX_DOTS = 12

export function CookMode() {
  const { id } = useParams()
  const recipeId = Number(id)
  const { status, data: recipe, error, reload } = useRequest(() => foodly.getRecipe(recipeId), [recipeId])
  const { byId: tags } = useTags()
  const currentUserId = useCurrentUserId()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const hasAppHistory = useHasAppHistory()
  const timerPanel = useTimerPanel()
  const wakeLock = useWakeLock(true)
  const [index, setIndex] = useState(0)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const afterRef = useRef<HTMLButtonElement>(null)
  const stepRef = useRef<HTMLDivElement>(null)
  // The way the last page turn went, for the slide (#780); null before the first one, so the first step just sits.
  const [direction, setDirection] = useState<1 | -1 | null>(null)
  const { checkedIds, toggle } = useCheckedIngredients(recipeId)
  const wide = useIsWideDesktop()
  const sheet = useIngredientSheet(wide)
  const view = useCookView()
  const textSize = useTextSize()
  const switched = useRef(false)
  const headerRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const withColumn = wide && recipe !== null && hasIngredients(recipe)
  const place = useInstructionsPlace({
    active: view === 'all' && recipe !== null,
    own: withColumn,
    layout: textSize,
    headerRef,
    areaRef,
  })
  // The size cook mode was opened with, as the raw params: the recipe (and its sizeNumber) may still be loading.
  const [arrivalSize] = useState(() => sizeOnly(searchParams).toString())

  useEffect(() => {
    openRecipe(recipeId)
  }, [recipeId])

  const plainName = recipe ? plainTagText(recipe.name, tags) : ''
  useDocumentTitle(recipe ? `Kochen: ${plainName} · Foodly` : 'Kochen · Foodly')

  const steps = recipe ? flattenSteps(recipe.sections) : []
  const stepCount = steps.length
  const query = sizeOnly(searchParams).toString()
  const detailHref = `/recipes/${id}${query ? `?${query}` : ''}`
  const sizeNumber = recipe?.sizeNumber ?? null
  const factor = parseSize(searchParams, sizeNumber)
  const setFactor = (next: number) => setSearchParams((p) => withSize(p, next, sizeNumber), { replace: true })
  const sizeChanged = parseSize(new URLSearchParams(arrivalSize), sizeNumber) !== factor

  // Back like the browser when an in-app entry lies behind (§3.4); otherwise to the recipe, replacing this entry so
  // Back doesn't return to cook mode. A size changed here must reach the detail (#210), and the entry behind still
  // has the old one, so then it goes forward to the recipe as well.
  const close = () => {
    if (hasAppHistory() && !sizeChanged) void navigate(-1)
    else {
      // A replace keeps the page's scroll position: the recipe would open as far down as „Ganze Anleitung“ was (#894).
      if (view === 'all') place.toTop()
      void navigate(detailHref, { replace: true })
    }
  }

  // Every page turn: buttons, ←/→, swipe and „Danach“ (#780).
  const page = (delta: 1 | -1) => {
    const target = Math.min(stepCount - 1, Math.max(0, index + delta))
    if (target === index) return
    // Arriving at step 1 disables "Zurück"; the step is mounted anew (its slide), so focus on a time chip or „Danach“
    // goes with it. Focus there would fall to the page, so it moves on to "Weiter".
    const focused = document.activeElement
    if ((target === 0 && focused === backRef.current) || stepRef.current?.contains(focused))
      focusQuietly(primaryRef.current)
    setDirection(delta)
    setIndex(target)
  }
  const goBack = () => page(-1)

  const changeView = (next: CookView) => {
    if (next === 'all') place.startAt(index)
    else {
      setDirection(null)
      setIndex(place.topStep())
      place.toTop()
    }
    switched.current = true
    setCookView(next)
  }
  // The footer goes with the switch, and the focus on it; the instructions' own area takes it, so the keyboard scrolls
  // it right away. (A page that scrolls as a whole does so without.)
  useEffect(() => {
    if (!switched.current) return
    switched.current = false
    if (view === 'all' && document.activeElement === document.body) areaRef.current?.focus({ preventScroll: true })
  }, [view])

  const panelOpen = timerPanel?.open ?? false
  // Owned here, not by the note: while it is open, ←/→ must not page the steps behind it (#453).
  const [noteOpen, setNoteOpen] = useState(false)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Radix handles Escape for its open layers first and marks it handled: an open popover, sheet or tooltip
      // (hovered ✕) closes on the first Esc, cook mode on the next.
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || panelOpen || sheet.open || noteOpen)
        return
      if (isEditable(e.target)) return
      if (e.key === 'Escape') close()
      // No steps yet (loading, error): paging now would leave the index outside the list once they arrive. In „Ganze
      // Anleitung“ (#894) there is nothing to page.
      else if (stepCount === 0 || view === 'all') return
      else if (e.key === 'ArrowLeft') goBack()
      else if (e.key === 'ArrowRight') page(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  // Not while a layer is open: a touch on the step then only closes the (non-modal) timer panel or the note.
  const swipe = useStepSwipe({ onSwipe: page, blocked: () => panelOpen || sheet.open || noteOpen || stepCount === 0 })

  const closeButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="ghost"
          size="icon"
          aria-label="Koch-Modus beenden"
          onClick={close}
          className="-ml-2 touch:size-10"
        >
          <X className="size-5" />
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>Koch-Modus beenden</TooltipContent>
    </Tooltip>
  )

  if (status !== 'ready' || !recipe) {
    return (
      <CookFrame
        header={
          <CookHeader close={closeButton}>
            {status === 'loading' ? (
              <>
                <h1 className="sr-only">Kochen</h1>
                <Skeleton className="h-5 w-48 max-w-full" />
              </>
            ) : (
              <h1 className="truncate font-semibold">Kochen</h1>
            )}
          </CookHeader>
        }
      >
        {status === 'loading' ? (
          <StepSkeleton />
        ) : (
          // RecipeLoadError drops this link on a 403 and offers only the list: the detail page would answer 403 as well.
          <RecipeLoadError
            error={error}
            onRetry={reload}
            replace
            extraAction={
              // replace: Back must not return to a cook mode that has nothing to show.
              <Button asChild variant="outline" size="sm">
                <Link to={detailHref} replace>
                  Zum Rezept
                </Link>
              </Button>
            }
          />
        )}
      </CookFrame>
    )
  }

  const title = (
    <h1 className="truncate font-semibold">
      <TagText value={recipe.name} />
    </h1>
  )

  // Design spec: without steps the frame shows only ✕ and the title, no bar and no footer.
  if (stepCount === 0) {
    return (
      <CookFrame header={<CookHeader close={closeButton}>{title}</CookHeader>}>
        <EmptyState
          icon={ChefHat}
          title="Dieses Rezept hat noch keine Schritte."
          action={
            <>
              <Button asChild variant="outline" size="sm">
                <Link to={detailHref} replace>
                  Zum Rezept
                </Link>
              </Button>
              {canEdit(recipe, currentUserId) && (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/recipes/${recipe.id}/edit`}>Bearbeiten</Link>
                </Button>
              )}
            </>
          }
        />
      </CookFrame>
    )
  }

  const step = steps[index]
  const next = nextStep(steps, index)
  const last = index === stepCount - 1
  const withIngredients = hasIngredients(recipe)
  const whole = view === 'all'
  const timerLabel = (s: CookStep) => `${plainName} · Schritt ${s.number}`
  const ingredientProps = { recipe, factor, onFactorChange: setFactor, checkedIds, onToggle: toggle }

  return (
    <CookFrame
      mainProps={whole ? undefined : swipe}
      headerRef={headerRef}
      areaRef={areaRef}
      areaLabel={whole ? 'Ganze Anleitung' : undefined}
      bar={<InstructionsBar view={view} onViewChange={changeView} textSize={textSize} />}
      aside={
        withColumn ? (
          <CookIngredientsColumn {...ingredientProps} takeFocus={sheet.handOver} onFocusTaken={sheet.handedOver} />
        ) : undefined
      }
      header={
        <>
          <CookHeader
            close={closeButton}
            actions={
              <>
                {currentUserId !== null && <CookNote recipeId={recipe.id} open={noteOpen} onOpenChange={setNoteOpen} />}
                {!wide && withIngredients && (
                  <CookIngredientsSheet open={sheet.open} onOpenChange={sheet.setOpen} {...ingredientProps} />
                )}
                {wakeLock.supported && (
                  <CompactToggle
                    pressed={wakeLock.enabled}
                    onClick={wakeLock.toggle}
                    label="Bildschirm anlassen"
                    tooltip={wakeLock.enabled ? 'Bildschirm bleibt an' : 'Bildschirm anlassen'}
                  >
                    <MugIcon steam={wakeLock.enabled} />
                  </CompactToggle>
                )}
              </>
            }
          >
            {title}
            <p className="truncate text-xs text-muted-foreground tabular-nums">
              {whole ? (
                `${stepCount} ${stepCount === 1 ? 'Schritt' : 'Schritte'}`
              ) : (
                <>
                  {step.sectionName && (
                    <>
                      <TagText value={step.sectionName} /> ·{' '}
                    </>
                  )}
                  Schritt {step.number} von {stepCount}
                </>
              )}
            </p>
          </CookHeader>
          {!whole && (
            <div
              role="progressbar"
              aria-label="Fortschritt"
              aria-valuemin={1}
              aria-valuemax={stepCount}
              aria-valuenow={step.number}
            >
              {/* The colours reach into postxl's Progress through its data-testids: it takes no bar or track classes. */}
              <Progress
                value={step.number / stepCount}
                className="mt-0 h-[3px] rounded-none [&>[data-testid=progress-bg]]:bg-border [&>[data-testid=progress-filled]]:bg-foreground"
              />
            </div>
          )}
        </>
      }
      footer={
        whole ? undefined : (
          <footer className="sticky bottom-0 z-10 flex items-center justify-between gap-4 border-t bg-background p-4 pr-[calc(1rem+env(safe-area-inset-right))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))]">
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={backRef}
                  variant="outline"
                  size="lg"
                  aria-label="Zurück"
                  className="h-12 w-12 px-0"
                  disabled={index === 0}
                  onClick={goBack}
                >
                  <ChevronLeft aria-hidden />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Zurück</TooltipContent>
            </Tooltip>
            <StepDots steps={steps} index={index} />
            {/* One button whose label changes, so keyboard focus stays on it when "Weiter" becomes "Fertig". */}
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={primaryRef}
                  size="lg"
                  aria-label={last ? undefined : 'Weiter'}
                  onFocus={skipQuietFocus}
                  className={cn('h-12', !last && 'w-12 px-0')}
                  onClick={last ? close : () => page(1)}
                >
                  {last ? (
                    <>
                      <Check aria-hidden />
                      Fertig
                    </>
                  ) : (
                    <ChevronRight aria-hidden />
                  )}
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>{last ? 'Koch-Modus beenden' : 'Weiter'}</TooltipContent>
            </Tooltip>
          </footer>
        )
      }
    >
      {whole ? (
        <WholeInstructions
          recipe={recipe}
          steps={steps}
          textSize={textSize}
          factor={factor}
          checkedIds={checkedIds}
          timerLabel={timerLabel}
          onDone={close}
        />
      ) : (
        <>
          {/* Paging moves no focus, so the new step is announced as one plain string (the visible text would be read in
          fragments, chip labels included). Outside the keyed step below: a remounted live region is not announced. */}
          <p aria-live="polite" aria-atomic="true" className="sr-only" data-testid="step-announcement">
            {`Schritt ${step.number} von ${stepCount}: ${plainTagText(step.text, tags)}`}
          </p>
          {/* A new element per step, so it slides in from the side it came from (#780); never with reduced motion. */}
          <div
            key={index}
            ref={stepRef}
            data-testid="cook-step"
            className={cn(
              direction === 1 && 'motion-safe:animate-step-from-right',
              direction === -1 && 'motion-safe:animate-step-from-left',
            )}
          >
            <h2 className="text-sm font-semibold text-muted-foreground tabular-nums">Schritt {step.number}</h2>
            <CookStepText view="steps" size={textSize} value={step.text} timerLabel={timerLabel(step)} />
            <CookNeed
              ingredients={recipe.sections[step.sectionIndex].ingredients}
              factor={factor}
              checkedIds={checkedIds}
            />
            {next && (
              // A tap on the preview pages on (#780); the name starts with where it leads, the visible text follows.
              <TriggerButton
                ref={afterRef}
                variant="ghost"
                onClick={() => page(1)}
                className="-mx-2 mt-8 block h-auto w-[calc(100%+1rem)] px-2 py-2 text-left text-[15px] font-normal whitespace-normal hover:bg-hover"
              >
                <span className="sr-only">Weiter zu Schritt {steps[index + 1].number}: </span>
                <span className="block text-xs font-semibold text-muted-foreground">Danach</span>
                <span className="text-muted-foreground">
                  {next.prefix && (
                    <>
                      <TagText value={next.prefix} /> ·{' '}
                    </>
                  )}
                  <TagText value={next.text} />
                </span>
              </TriggerButton>
            )}
          </div>
        </>
      )}
    </CookFrame>
  )
}

function CookFrame({
  header,
  bar,
  footer,
  aside,
  mainProps,
  headerRef,
  areaRef,
  areaLabel,
  children,
}: {
  header: ReactNode
  // View switch and text size (#894), above the instructions; stays while they scroll.
  bar?: ReactNode
  footer?: ReactNode
  aside?: ReactNode
  // The swipe handlers (#780): the whole step area pages, also below a short step.
  mainProps?: ReturnType<typeof useStepSwipe>
  headerRef?: RefObject<HTMLDivElement>
  areaRef?: RefObject<HTMLDivElement>
  // Names the instructions' own scroll area and makes it a tab stop, so the keyboard can scroll it.
  areaLabel?: string
  children: ReactNode
}) {
  return (
    // With the ingredient column the frame fills the screen, column and instructions scroll on their own, and bar and
    // footer belong to the instructions only (#894). The scroller spans the full width, so the wheel works beside the
    // centred 860 px too. Without the column the page scrolls between header and footer.
    <div className={cn('flex flex-col bg-background text-foreground', aside ? 'h-dvh' : 'min-h-dvh')}>
      <div ref={headerRef} className="sticky top-0 z-10 bg-background">
        {header}
        {!aside && bar}
      </div>
      <div className={cn('flex flex-1', aside && 'min-h-0')}>
        {aside}
        <div className={cn('flex min-w-0 flex-1 flex-col', aside && 'min-h-0')}>
          {aside && bar}
          <div
            ref={areaRef}
            {...(aside && areaLabel && { role: 'region', 'aria-label': areaLabel, tabIndex: 0 })}
            className={cn(
              'flex flex-1 flex-col',
              aside && 'min-h-0 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 outline-ring',
            )}
          >
            <main
              {...mainProps}
              className={cn(
                'mx-auto w-full max-w-[860px] flex-1 px-10 pt-[8vh] pb-10 lg:px-14 phone:px-5 phone:pt-7',
                // Vertical scrolling and pinch-zoom stay the browser's; the slide must not widen the scroller.
                mainProps && 'touch-pan-y touch-pinch-zoom overflow-x-clip',
                !footer && 'pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
                areaLabel && 'pt-6 phone:pt-4',
              )}
            >
              {children}
            </main>
          </div>
          {footer}
        </div>
      </div>
    </div>
  )
}

function CookHeader({ close, actions, children }: { close: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    // viewport-fit=cover (#220): header and footer keep their content clear of notch and home indicator.
    <header className="flex items-center gap-3 px-4 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] pr-[calc(1rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))]">
      {close}
      <div className="min-w-0 flex-1">{children}</div>
      {actions}
      <TimerPanel />
    </header>
  )
}

function StepDots({ steps, index }: { steps: CookStep[]; index: number }) {
  if (steps.length > MAX_DOTS) {
    return (
      <span className="text-sm tabular-nums">
        {index + 1} / {steps.length}
      </span>
    )
  }
  // The header says "Schritt x von y" already; the dots are decoration.
  return (
    <div aria-hidden className="flex items-center gap-1.5" data-testid="step-dots">
      {steps.map((s, i) => (
        <span
          key={s.number}
          className={cn(
            'h-2 rounded-full',
            i === index ? 'w-[22px] rounded-sm bg-foreground' : 'w-2',
            i < index ? 'bg-muted-foreground' : i > index && 'bg-border',
          )}
        />
      ))}
    </div>
  )
}

function StepSkeleton() {
  return (
    <div role="status" data-testid="cook-skeleton">
      <span className="sr-only">Schritt wird geladen</span>
      <Skeleton className="h-4 w-20" />
      <Skeleton className="mt-3 h-9 w-full" />
      <Skeleton className="mt-2 h-9 w-4/5" />
      <Skeleton className="mt-10 h-4 w-1/2" />
    </div>
  )
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  // A ticked checkbox keeps focus; the arrow keys must still page then.
  if (target instanceof HTMLInputElement) return target.type !== 'checkbox'
  return target.isContentEditable || ['TEXTAREA', 'SELECT'].includes(target.tagName)
}
