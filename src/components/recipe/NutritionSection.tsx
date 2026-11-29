import { Suspense, lazy } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Collapse, CollapseContent, CollapseTrigger } from '@postxl/ui-components'
import type { Recipe } from '../../api/protocol'

// The panel and its nutrient table load on first open only (CollapseContent unmounts while closed), so the detail
// page's entry chunk stays as it was.
const NutritionPanel = lazy(() => import('./NutritionPanel').then((m) => ({ default: m.NutritionPanel })))

export function NutritionSection({
  recipe,
  factor,
}: {
  recipe: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'>
  factor: number
}) {
  const hasIngredients = recipe.sections.some((s) => s.ingredients.length > 0)
  if (!recipe.nutrition && !hasIngredients) return null
  return (
    <Collapse className="group/nutri mt-10">
      <h2 className="font-display text-[19px] leading-tight text-foreground">
        <Button
          asChild
          variant="ghost"
          className="h-auto gap-2 px-0 py-1 font-display text-[19px] text-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent has-[>svg]:px-0"
        >
          <CollapseTrigger>
            <ChevronDown className="size-4 shrink-0 text-subtle-foreground transition-transform group-data-[state=closed]/nutri:-rotate-90" />
            Nährwerte
          </CollapseTrigger>
        </Button>
      </h2>
      <CollapseContent>
        <Suspense fallback={null}>
          <NutritionPanel recipe={recipe} factor={factor} />
        </Suspense>
      </CollapseContent>
    </Collapse>
  )
}
