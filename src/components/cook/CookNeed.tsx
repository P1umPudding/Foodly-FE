// „Dafür“ below the step (#210): the ingredients of the step's section as chips with scaled amounts. The model knows
// no step-to-ingredient link (design spec, decision 4), so it is the whole section. No visible heading (mockup).
import { cn } from '@postxl/ui-components'
import { TagText } from '../TagText'
import { UnitHint } from '../recipe/UnitHint'
import { ingredientParts, scaleAmount } from '../../api/views'
import type { RecipeIngredient, RecipeIngredientId } from '../../api/protocol'

export function CookNeed({
  ingredients,
  factor,
  checkedIds,
}: {
  ingredients: RecipeIngredient[]
  factor: number
  checkedIds: ReadonlySet<RecipeIngredientId>
}) {
  if (ingredients.length === 0) return null
  return (
    // role: Safari drops list semantics from a list-style: none list.
    <ul role="list" aria-label="Dafür" className="flex flex-wrap gap-2">
      {ingredients.map((line) => {
        const { amountText, unit, name } = ingredientParts({ ...line, amount: scaleAmount(line.amount, factor) })
        const hasQuantity = Boolean(amountText || unit)
        const checked = checkedIds.has(line.id)
        const hasRest = Boolean(name) || checked
        return (
          <li
            key={line.id}
            className={cn(
              'inline-flex h-[30px] max-w-full min-w-0 items-center gap-1 rounded-sm bg-tag px-3 text-base font-medium text-muted-foreground',
              checked && 'line-through opacity-50',
            )}
          >
            {/* Only the name truncates: the unit's tooltip trigger must stay visible and reachable (#378). The
                space between the flex items is drawn by gap-1; the text node keeps it for screen readers. */}
            {hasQuantity && (
              <span className="shrink-0 whitespace-nowrap">
                <TagText value={amountText} />
                {amountText && unit && ' '}
                {unit && <UnitHint unit={unit} />}
              </span>
            )}
            {hasQuantity && hasRest && ' '}
            {hasRest && (
              <span className="truncate">
                <TagText value={name} />
                {checked && <span className="sr-only"> (abgehakt)</span>}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
