// „Gemappt“ (#706, spec Flow A): every catalog entry with at least one recipe line, with its category, lines, recipes
// and aliases (a list, no counts per alias). Sortable, filtered by category (`cat`, comma-separated), with the top 20
// as bars. A usage entry the catalog doesn't know is left out.
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { Carrot, Filter } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from '@postxl/ui-components'
import type { AdminIngredientUsage, Ingredient, IngredientCategory } from '../../../api/protocol'
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  isIngredientCategory,
} from '../../../catalog/ingredientCategories'
import { userErrorText } from '../../../lib/errorMessage'
import { GroupRowsSkeleton } from '../../group/GroupRows'
import { ROW_DIVIDER } from '../../rowDivider'
import { TriggerButton } from '../../TriggerButton'
import { EmptyState, ErrorState } from '../../StateCard'
import { countText } from '../format'
import { AnalysisTable, type Header } from './AnalysisTable'
import { byText, sortRows, useAnalysisSort, type SortColumn } from './analysisSort'
import { UsageBars } from './UsageBars'
import { useAnalysisData } from './useAnalysisData'

export type MappedRow = {
  id: number
  name: string
  category: IngredientCategory
  aliases: string[]
  lines: number
  recipes: number
}

export function joinUsage(usage: readonly AdminIngredientUsage[], catalog: readonly Ingredient[]): MappedRow[] {
  const byId = new Map(catalog.map((i) => [i.id, i]))
  return usage.flatMap((u) => {
    const entry = byId.get(u.ingredientId)
    if (!entry) return []
    return [
      {
        id: entry.id,
        name: entry.name,
        category: entry.category,
        aliases: entry.aliases ?? [],
        lines: u.lines,
        recipes: u.recipes,
      },
    ]
  })
}

export const MAPPED_COLUMNS: SortColumn<MappedRow>[] = [
  { key: 'name', label: 'Zutat', numeric: false, compare: (a, b) => byText(a.name, b.name) },
  {
    key: 'category',
    label: 'Kategorie',
    numeric: false,
    compare: (a, b) => byText(INGREDIENT_CATEGORY_LABELS[a.category], INGREDIENT_CATEGORY_LABELS[b.category]),
  },
  { key: 'lines', label: 'Zeilen', numeric: true, compare: (a, b) => a.lines - b.lines },
  { key: 'recipes', label: 'Rezepte', numeric: true, compare: (a, b) => a.recipes - b.recipes },
  {
    key: 'aliases',
    label: 'Synonyme',
    numeric: false,
    compare: (a, b) => byText(a.aliases.join(', '), b.aliases.join(', ')),
    missing: (r) => r.aliases.length === 0,
  },
]

const byName = (a: MappedRow, b: MappedRow) => byText(a.name, b.name)

export function parseCategories(value: string | null): IngredientCategory[] {
  return (value ?? '').split(',').filter(isIngredientCategory)
}

export function MappedView() {
  const state = useAnalysisData('usage')
  const sort = useAnalysisSort(MAPPED_COLUMNS)
  const [params, setParams] = useSearchParams()
  const categories = parseCategories(params.get('cat'))
  const setCategories = (next: IngredientCategory[]) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next.length === 0) out.delete('cat')
        else out.set('cat', INGREDIENT_CATEGORIES.filter((c) => next.includes(c)).join(','))
        return out
      },
      { replace: true },
    )

  const usage = state.status === 'ready' ? state.data : null
  const catalog = state.status === 'ready' ? state.catalog : null
  const all = useMemo(() => (usage && catalog ? joinUsage(usage, catalog) : []), [usage, catalog])
  const filtered = categories.length === 0 ? all : all.filter((r) => categories.includes(r.category))
  const rows = sortRows(filtered, sort.column, sort.dir, byName)
  const metric = sort.column.key === 'lines' ? 'lines' : 'recipes'

  if (state.status === 'loading')
    return (
      <div aria-busy>
        <GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />
      </div>
    )
  if (state.status === 'error')
    return (
      <ErrorState
        title="Zutaten konnten nicht geladen werden"
        description={userErrorText(state.error)}
        onRetry={state.retry}
      />
    )
  if (all.length === 0) return <EmptyState icon={Carrot} title="Noch keine verknüpften Zutaten." />

  const headers: Header<MappedRow>[] = MAPPED_COLUMNS.map((c) => ({
    key: c.key,
    label: c.label,
    numeric: c.numeric,
    sort: c,
  }))

  return (
    <div className="flex flex-col gap-3">
      <CategoryFilter selected={categories} onChange={setCategories} />
      {rows.length === 0 ? (
        <EmptyState icon={Filter} title="Keine Zutaten in diesen Kategorien." compact />
      ) : (
        <>
          <UsageBars
            title={metric === 'lines' ? 'Top 20 nach Zeilen' : 'Top 20 nach Rezepten'}
            bars={rows.map((r) => ({ id: String(r.id), label: r.name, value: r[metric] }))}
          />
          <AnalysisTable
            label="Verknüpfte Zutaten"
            headers={headers}
            sort={sort}
            desktopRows={rows.map((r) => (
              <tr key={r.id} className="border-t border-divider">
                <td className="px-2 py-2 font-medium">{r.name}</td>
                <td className="px-2 py-2 text-muted-foreground">{INGREDIENT_CATEGORY_LABELS[r.category]}</td>
                <td className="px-2 py-2 text-right tabular-nums">{r.lines.toLocaleString('de-DE')}</td>
                <td className="px-2 py-2 text-right tabular-nums">{r.recipes.toLocaleString('de-DE')}</td>
                <td className="px-2 py-2 text-muted-foreground">{r.aliases.join(', ')}</td>
              </tr>
            ))}
            phoneRows={rows.map((r) => (
              <li key={r.id} className={cn(ROW_DIVIDER, 'flex flex-col gap-0.5 px-3 py-2.5')}>
                <span className="font-medium">{r.name}</span>
                <span className="text-sm text-muted-foreground">
                  {INGREDIENT_CATEGORY_LABELS[r.category]} · {countText(r.lines, 'Zeile', 'Zeilen')} ·{' '}
                  {countText(r.recipes, 'Rezept', 'Rezepte')}
                </span>
                {r.aliases.length > 0 && (
                  <span className="text-sm text-muted-foreground">Synonyme: {r.aliases.join(', ')}</span>
                )}
              </li>
            ))}
          />
        </>
      )}
    </div>
  )
}

function CategoryFilter({
  selected,
  onChange,
}: {
  selected: IngredientCategory[]
  onChange: (next: IngredientCategory[]) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <TriggerButton variant="outline" size="sm" className="gap-1.5 touch:h-10">
            <Filter aria-hidden className="size-4" />
            {selected.length === 0 ? 'Alle Kategorien' : countText(selected.length, 'Kategorie', 'Kategorien')}
          </TriggerButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[60vh] overflow-y-auto">
          {INGREDIENT_CATEGORIES.map((c) => (
            <DropdownMenuCheckboxItem
              key={c}
              checked={selected.includes(c)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) => onChange(on ? [...selected, c] : selected.filter((s) => s !== c))}
            >
              {INGREDIENT_CATEGORY_LABELS[c]}
            </DropdownMenuCheckboxItem>
          ))}
          {selected.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange([])}>Alle Kategorien zeigen</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {selected.length > 0 && (
        <span className="truncate text-sm text-muted-foreground">
          {selected.map((c) => INGREDIENT_CATEGORY_LABELS[c]).join(', ')}
        </span>
      )}
    </div>
  )
}
