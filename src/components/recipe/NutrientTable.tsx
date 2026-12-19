// The nutrient table of the recipe page (#351), also the planner day's (#777): rows in the EU label's order with the
// „davon“ rows indented, one right-aligned column per reference („pro Portion“, „pro Person“, „gesamt“).
import {
  NUTRIENT_LABELS,
  NUTRIENT_PARENT,
  formatNutrient,
  type NutrientKey,
  type Totals,
} from '../../nutrition/compute'

export type NutrientColumn = { label: string; values: Partial<Totals> }

export function NutrientTable({ keys, columns }: { keys: NutrientKey[]; columns: NutrientColumn[] }) {
  const isIndented = (key: NutrientKey) => {
    const parent = NUTRIENT_PARENT[key]
    return parent !== undefined && keys.includes(parent)
  }
  return (
    <table className="w-full max-w-md">
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th className="py-1 text-left font-medium">
            <span className="sr-only">Nährwert</span>
          </th>
          {columns.map((c) => (
            <th key={c.label} className="py-1 pl-3 text-right font-medium whitespace-nowrap">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => (
          <tr key={key} className="border-t">
            {/* The parent is in the label's text („davon Zucker“), the indent is only the look; no indent without the parent row. */}
            <th scope="row" className={`py-1 text-left font-normal text-foreground ${isIndented(key) ? 'pl-4' : ''}`}>
              {NUTRIENT_LABELS[key]}
            </th>
            {columns.map((c) => (
              <td key={c.label} className="py-1 pl-3 text-right whitespace-nowrap tabular-nums">
                {formatNutrient(key, c.values[key] ?? 0)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
