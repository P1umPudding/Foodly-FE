import { NUTRIENT_LABELS, formatNutrient, nutritionView } from '../../nutrition/compute'
import { useIngredients } from '../../catalog/CatalogProvider'
import type { Recipe } from '../../api/protocol'

export function NutritionPanel({
  recipe,
  factor,
}: {
  recipe: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'>
  factor: number
}) {
  const { byId } = useIngredients()
  const view = nutritionView(recipe, factor, byId)
  const approx = view.source === 'computed'
  const nothing = view.source === 'computed' && view.counted === 0

  return (
    <div className="mt-3 text-sm">
      {nothing ? (
        <p className="text-muted-foreground">Keine Nährwerte berechenbar.</p>
      ) : (
        <table className="w-full max-w-md">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="py-1 text-left font-medium">
                <span className="sr-only">Nährwert</span>
              </th>
              {view.perPortion && <th className="py-1 text-right font-medium">pro Portion</th>}
              <th className="py-1 text-right font-medium">gesamt</th>
            </tr>
          </thead>
          <tbody>
            {view.keys.map((key) => (
              <tr key={key} className="border-t">
                <th scope="row" className="py-1 text-left font-normal text-foreground">
                  {NUTRIENT_LABELS[key]}
                </th>
                {view.perPortion && (
                  <td className="py-1 text-right tabular-nums">
                    {formatNutrient(key, view.perPortion[key] ?? 0, approx)}
                  </td>
                )}
                <td className="py-1 text-right tabular-nums">{formatNutrient(key, view.total[key] ?? 0, approx)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {view.source === 'recipe' ? 'Angaben der Quelle.' : 'Richtwerte, aus den Zutaten berechnet.'}
      </p>
      {view.missing.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          {nothing
            ? 'Nicht berechenbar'
            : `Ohne ${view.missing.length} ${view.missing.length === 1 ? 'Zutat' : 'Zutaten'} berechnet`}
          : {view.missing.join(', ')}
        </p>
      )}
    </div>
  )
}
