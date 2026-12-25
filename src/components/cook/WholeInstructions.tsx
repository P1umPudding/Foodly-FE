// „Ganze Anleitung“ in cook mode (#894): all steps below each other, per section with its name and ingredients. The
// data attributes are what useInstructionsPlace finds steps and sections by.
import { Check } from 'lucide-react'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { CookNeed } from './CookNeed'
import { CookStepText } from './CookStepText'
import type { CookStep } from '../../cook/steps'
import type { TextSize } from '../../cook/settings'
import type { Recipe, RecipeIngredientId } from '../../api/protocol'

export function WholeInstructions({
  recipe,
  steps,
  textSize,
  factor,
  checkedIds,
  timerLabel,
  onDone,
}: {
  recipe: Recipe
  steps: CookStep[]
  textSize: TextSize
  factor: number
  checkedIds: ReadonlySet<RecipeIngredientId>
  timerLabel: (step: CookStep) => string
  onDone: () => void
}) {
  return (
    // The scroll margin keeps a button reached with Shift+Tab clear of the sticky header and bar.
    <div className="[&_button]:scroll-mt-16">
      {recipe.sections.map((section, sectionIndex) => {
        const own = steps.filter((s) => s.sectionIndex === sectionIndex)
        if (own.length === 0) return null
        const name = own[0].sectionName
        const StepHeading = name ? 'h3' : 'h2'
        return (
          <div key={section.id} data-section className="mb-12">
            {name && (
              <h2 className="mb-3 text-lg font-semibold wrap-anywhere">
                <TagText value={name} />
              </h2>
            )}
            <CookNeed ingredients={section.ingredients} factor={factor} checkedIds={checkedIds} />
            {own.map((step) => (
              <div key={step.number} data-step className="mt-6">
                <StepHeading className="text-sm font-semibold text-muted-foreground tabular-nums">
                  Schritt {step.number}
                </StepHeading>
                <CookStepText view="all" size={textSize} value={step.text} timerLabel={timerLabel(step)} />
              </div>
            ))}
          </div>
        )
      })}
      <TriggerButton size="lg" className="h-12" onClick={onDone}>
        <Check aria-hidden />
        Fertig
      </TriggerButton>
    </div>
  )
}
