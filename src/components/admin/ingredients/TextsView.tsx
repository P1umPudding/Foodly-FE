// „Freitexte“ (#707, spec Flow B, reading part): free-text lines grouped into similar spellings
// (`groupIngredientTexts`), each with its catalog suggestion. Sortable, with the top 20 as bars; no category filter,
// free texts have none.
import { useMemo } from 'react'
import { Carrot } from 'lucide-react'
import { groupIngredientTexts, type IngredientGroup } from '../../../admin/ingredientGrouping'
import { userErrorText } from '../../../lib/errorMessage'
import { GroupRowsSkeleton } from '../../group/GroupRows'
import { EmptyState, ErrorState } from '../../StateCard'
import { AnalysisTable, type Header } from './AnalysisTable'
import { byText, sortRows, useAnalysisSort, type SortColumn } from './analysisSort'
import { TextGroupListItem, TextGroupTableRow } from './TextGroupRow'
import { UsageBars } from './UsageBars'
import { useAnalysisData } from './useAnalysisData'

export const TEXT_COLUMNS: SortColumn<IngredientGroup>[] = [
  { key: 'text', label: 'Freitext', numeric: false, compare: (a, b) => byText(a.lead.text, b.lead.text) },
  { key: 'lines', label: 'Zeilen', numeric: true, compare: (a, b) => a.lines - b.lines },
  { key: 'recipes', label: 'Rezepte', numeric: true, compare: (a, b) => a.recipesUpTo - b.recipesUpTo },
  {
    key: 'unit',
    label: 'Einheit',
    numeric: false,
    compare: (a, b) => byText(a.topUnit ?? '', b.topUnit ?? ''),
    missing: (g) => g.topUnit === null,
  },
]

const HEADERS: Header<IngredientGroup>[] = [
  ...TEXT_COLUMNS.map((c) => ({ key: c.key, label: c.label, numeric: c.numeric, sort: c })),
  { key: 'suggestion', label: 'Vorschlag' },
]

export const byLead = (a: IngredientGroup, b: IngredientGroup) =>
  byText(a.lead.text, b.lead.text) || byText(a.key, b.key)

export function TextsView() {
  const state = useAnalysisData('texts')
  const sort = useAnalysisSort(TEXT_COLUMNS)
  const texts = state.status === 'ready' ? state.data : null
  const catalog = state.status === 'ready' ? state.catalog : null
  const groups = useMemo(() => (texts && catalog ? groupIngredientTexts(texts, catalog) : []), [texts, catalog])

  if (state.status === 'loading')
    return (
      <div aria-busy>
        <GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />
      </div>
    )
  if (state.status === 'error')
    return (
      <ErrorState
        title="Freitexte konnten nicht geladen werden"
        description={userErrorText(state.error)}
        onRetry={state.retry}
      />
    )
  if (groups.length === 0) return <EmptyState icon={Carrot} title="Keine Freitext-Zutaten – alles ist verknüpft." />

  const rows = sortRows(groups, sort.column, sort.dir, byLead)
  const byLines = sort.column.key === 'lines'
  return (
    <div className="flex flex-col gap-3">
      <UsageBars
        title={byLines ? 'Top 20 nach Zeilen' : 'Top 20 nach Rezepten (bis zu)'}
        bars={rows.map((g) => ({ id: g.key, label: g.lead.text, value: byLines ? g.lines : g.recipesUpTo }))}
      />
      <AnalysisTable
        label="Freitext-Gruppen"
        headers={HEADERS}
        sort={sort}
        desktopRows={rows.map((g) => (
          <TextGroupTableRow key={g.key} group={g} />
        ))}
        phoneRows={rows.map((g) => (
          <TextGroupListItem key={g.key} group={g} />
        ))}
      />
    </div>
  )
}
