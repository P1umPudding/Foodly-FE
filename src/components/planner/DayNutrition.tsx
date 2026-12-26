// „Nährwerte: ca. 1.850 kcal pro Person · 6.400 kcal gesamt“ under a planner day's meals (#777), folded open into the
// recipe page's table with the columns „pro Person“ and „gesamt“. The recipes load once the day is on screen (or when
// it is opened); until then the row holds its place with a placeholder of the same height.
import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Collapse, CollapseContent, CollapseTrigger } from '@postxl/ui-components'
import type { MealPlanEntry } from '../../api/protocol'
import { useIngredients } from '../../catalog/CatalogProvider'
import { dayNutrition, dayRecipeIds, formatKcal, gapsHint, type DayNutrition as DaySum } from '../../nutrition/day'
import { usePlanRecipes } from '../../planner/planRecipes'
import { NutrientTable } from '../recipe/NutrientTable'

const ROW = 'flex min-h-8 items-center gap-1.5 text-xs'

// A callback ref: the row may render nothing at first (no recipes yet) and get its element later.
function useOnScreen(): [(el: Element | null) => void, boolean] {
  const [el, setEl] = useState<Element | null>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!el || seen) return
    const io = new IntersectionObserver((records) => {
      if (records.some((r) => r.isIntersecting)) setSeen(true)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [el, seen])
  return [setEl, seen]
}

function summary(sum: DaySum): string {
  const kcal = sum.keys.includes('kcal')
  if (!kcal) return 'Nährwerte (ca.)'
  const parts = [
    ...(sum.perPerson ? [`${formatKcal(sum.perPerson.kcal ?? 0)} pro Person`] : []),
    `${formatKcal(sum.total.kcal ?? 0)} gesamt`,
  ]
  return `Nährwerte: ca. ${parts.join(' · ')}`
}

export function DayNutrition({ entries: all }: { entries: MealPlanEntry[] }) {
  // „Überlegungen“ (no slot) are not planned for good yet, so they don't count (#846).
  const entries = all.filter((e) => e.slotId !== null)
  const ids = dayRecipeIds(entries)
  const [ref, onScreen] = useOnScreen()
  const [open, setOpen] = useState(false)
  const recipeOf = usePlanRecipes(ids, onScreen || open)
  const catalog = useIngredients()
  const hasRecipes = entries.some((e) => e.recipe !== null)
  if (!hasRecipes) return null

  const sum = dayNutrition(entries, recipeOf, catalog.byId, catalog.status === 'error')
  // Computed values need the catalog; a recipe with its own values doesn't, so only a pending catalog waits.
  const waiting = sum.pending || catalog.status === 'loading'
  const allFailed = !waiting && sum.counted === 0 && sum.gaps.some((g) => g.reason === 'notLoaded')
  // Nothing usable at all (only free text, „Kein Zugriff“, recipes without values): no row.
  if (!waiting && sum.counted === 0 && !allFailed) return null

  return (
    <div ref={ref} className="py-2">
      {waiting ? (
        <p className={`${ROW} text-muted-foreground`} aria-busy>
          Nährwerte …
        </p>
      ) : allFailed ? (
        <p className={`${ROW} text-muted-foreground`}>Nährwerte nicht verfügbar</p>
      ) : (
        <Collapse open={open} onOpenChange={setOpen} className="group/daynutri">
          <Button
            asChild
            variant="ghost"
            className="h-auto min-h-8 w-full justify-start gap-1.5 px-0 py-1 text-left text-xs font-normal whitespace-normal text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent has-[>svg]:px-0"
          >
            <CollapseTrigger>
              <ChevronDown className="size-3.5 shrink-0 transition-transform group-data-[state=closed]/daynutri:-rotate-90" />
              <span className="min-w-0">{summary(sum)}</span>
            </CollapseTrigger>
          </Button>
          <CollapseContent>
            <div className="mt-1 text-sm">
              <NutrientTable
                keys={sum.keys}
                columns={[
                  ...(sum.perPerson ? [{ label: 'pro Person', values: sum.perPerson }] : []),
                  { label: 'gesamt', values: sum.total },
                ]}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Ca.-Werte aus den Rezepten{sum.partial ? ', teilweise geschätzt und unvollständig' : ''}.
              </p>
              {gapsHint(sum.gaps) && <p className="mt-1 text-xs text-foreground">{gapsHint(sum.gaps)}</p>}
            </div>
          </CollapseContent>
        </Collapse>
      )}
    </div>
  )
}
