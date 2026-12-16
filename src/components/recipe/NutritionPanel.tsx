import { NUTRIENT_LABELS, NUTRIENT_PARENT, formatNutrient, missingCount, nutritionView } from '../../nutrition/compute'
import { useIngredients } from '../../catalog/CatalogProvider'
import { ErrorState } from '../StateCard'
import type { Recipe } from '../../api/protocol'

export function NutritionPanel({
  recipe,
  factor,
}: {
  recipe: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'>
  factor: number
}) {
  const catalog = useIngredients()
  const view = nutritionView(recipe, factor, catalog.byId)
  const computed = view.source === 'computed'
  // Computed values need the catalog; without it every line would read as "nicht berechenbar".
  if (computed && catalog.status === 'loading') return <p className="mt-3 text-sm text-muted-foreground">Lädt …</p>
  if (computed && catalog.status === 'error')
    return (
      <ErrorState
        compact
        className="mt-3"
        title="Zutaten konnten nicht geladen werden"
        description="Ohne sie lassen sich die Nährwerte nicht berechnen."
        onRetry={catalog.retry}
      />
    )
  const isIndented = (key: (typeof view.keys)[number]) => {
    const parent = NUTRIENT_PARENT[key]
    return parent !== undefined && view.keys.includes(parent)
  }
  const nothing = view.source === 'computed' && view.counted === 0
  const { unconvertible, freeText, noAmount, noValues } = view.missing
  const total = missingCount(view.missing)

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
                {/* The parent is in the label's text („davon Zucker“), the indent is only the look; no indent without the parent row. */}
                <th
                  scope="row"
                  className={`py-1 text-left font-normal text-foreground ${isIndented(key) ? 'pl-4' : ''}`}
                >
                  {NUTRIENT_LABELS[key]}
                </th>
                {view.perPortion && (
                  <td className="py-1 text-right tabular-nums">{formatNutrient(key, view.perPortion[key] ?? 0)}</td>
                )}
                <td className="py-1 text-right tabular-nums">{formatNutrient(key, view.total[key] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {view.source === 'recipe' ? 'Angaben der Quelle.' : 'Geschätzt aus den Zutaten.'}
      </p>
      {total > 0 && (
        <div className="mt-1 flex flex-col gap-0.5">
          <p className="text-xs text-muted-foreground">
            {nothing ? 'Nicht berechenbar' : `Ohne ${total} ${total === 1 ? 'Zutat' : 'Zutaten'} berechnet`}
          </p>
          {unconvertible.length > 0 && (
            <p className="text-xs text-foreground">
              Nicht umrechenbar:{' '}
              {unconvertible.map((m) => (m.quantity ? `${m.name} (${m.quantity})` : m.name)).join(', ')}
            </p>
          )}
          {freeText.length > 0 && <p className="text-xs text-foreground">Nicht im Katalog: {freeText.join(', ')}</p>}
          {noAmount.length > 0 && (
            <p className="text-xs text-muted-foreground">Ohne Mengenangabe: {noAmount.join(', ')}</p>
          )}
          {noValues.length > 0 && (
            <p className="text-xs text-muted-foreground">Ohne Nährwerte im Katalog: {noValues.join(', ')}</p>
          )}
        </div>
      )}
    </div>
  )
}
