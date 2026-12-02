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
              'inline-flex min-h-[30px] max-w-full min-w-0 flex-wrap items-center gap-1 rounded-sm bg-tag px-3 py-1 text-base font-medium text-muted-foreground',
              checked && 'line-through opacity-50',
            )}
          >
            {/* Only the name truncates: the unit's tooltip trigger must stay visible and reachable (#378), and clipping
                the amount would also clip the trigger's focus ring. So an amount wider than the chip wraps instead
                (#425). The name's basis-12 keeps it on the first line, truncated as before, unless less than 3rem is
                left there; max-w-max stops that basis from widening short names. gap-1 draws the space; a bare text
                node between flex items is dropped from layout and possibly from the accessibility tree, so the spoken
                space is an sr-only span. */}
            {hasQuantity && (
              <span className="max-w-full shrink-0">
                <TagText value={amountText} />
                {amountText && unit && ' '}
                {unit && <UnitHint unit={unit} />}
              </span>
            )}
            {hasQuantity && name && <span className="sr-only"> </span>}
            {hasRest && (
              <span className="min-w-0 max-w-max flex-1 basis-12 truncate">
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
