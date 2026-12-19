import { missingCount, nutritionView } from '../../nutrition/compute'
import { NutrientTable } from './NutrientTable'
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
  const nothing = view.source === 'computed' && view.counted === 0
  const { unconvertible, freeText, noAmount, noValues } = view.missing
  const total = missingCount(view.missing)

  return (
    <div className="mt-3 text-sm">
      {nothing ? (
        <p className="text-muted-foreground">Keine Nährwerte berechenbar.</p>
      ) : (
        <NutrientTable
          keys={view.keys}
          columns={[
            ...(view.perPortion ? [{ label: 'pro Portion', values: view.perPortion }] : []),
            { label: 'gesamt', values: view.total },
          ]}
        />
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
