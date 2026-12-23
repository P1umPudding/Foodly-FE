// The first step of the takeover (#826): one recipe with its servings, or a period of a plan.
import { useId, type RefObject } from 'react'
import { Input, Label } from '@postxl/ui-components'
import type { Group, MealPlanRange, Recipe } from '../../api/protocol'
import type { PlanFilter as PlanFilterValue } from '../../planner/urlState'
import { rangeProblem } from '../../shopping/planSources'
import { Field, ServingsStepper } from '../planner/PlanEntryDialog'
import { PlanFilter } from '../planner/PlanFilter'
import { RecipePicker } from '../planner/RecipePicker'

export function RecipeSourceFields({
  recipe,
  onRecipe,
  servings,
  onServings,
  searchRef,
}: {
  recipe: Recipe | null
  onRecipe: (recipe: Recipe) => void
  servings: number | null
  onServings: (servings: number) => void
  searchRef: RefObject<HTMLInputElement>
}) {
  return (
    <>
      <RecipePicker group={undefined} value={recipe} onChange={onRecipe} searchRef={searchRef} />
      {servings !== null && (
        <Field label="Portionen">
          <ServingsStepper value={servings} base={recipe?.sizeNumber ?? 1} onChange={onServings} />
        </Field>
      )}
    </>
  )
}

export function PlanSourceFields({
  range,
  onRange,
  plan,
  onPlan,
  groups,
  firstRef,
}: {
  range: MealPlanRange
  onRange: (range: MealPlanRange) => void
  plan: PlanFilterValue
  onPlan: (plan: PlanFilterValue) => void
  groups: Group[]
  firstRef: RefObject<HTMLInputElement>
}) {
  const id = useId()
  const problem = rangeProblem(range)
  const day = (key: 'from' | 'to', label: string) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <Label htmlFor={`${id}-${key}`} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      <Input
        id={`${id}-${key}`}
        ref={key === 'from' ? firstRef : undefined}
        type="date"
        value={range[key]}
        onChange={(e) => onRange({ ...range, [key]: e.target.value })}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="touch:h-10"
      />
    </div>
  )
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex gap-3">
          {day('from', 'Von')}
          {day('to', 'Bis')}
        </div>
        {problem && (
          <p id={`${id}-problem`} className="text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
      <Field label="Plan">
        <PlanFilter value={plan} groups={groups} withAll={false} onChange={onPlan} />
      </Field>
    </>
  )
}
