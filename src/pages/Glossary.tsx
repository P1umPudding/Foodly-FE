// „Abkürzungen & Mengen“ (#350): what EL, Msp. or Pck. stand for and roughly how many grams a spoonful is. The
// abbreviations are a static list (src/glossary/); the quantities come from the ingredient catalog (#550).
import { useDeferredValue, useMemo, useState } from 'react'
import { Card, Input, cn } from '@postxl/ui-components'
import { foodly } from '../api'
import { ROW_DIVIDER } from '../components/rowDivider'
import { TouchSwitch } from '../components/TouchSwitch'
import { Page } from '../components/shell/Page'
import { useRequest } from '../hooks/useRequest'
import { ALL_ABBREVIATIONS, abbreviationsFor } from '../glossary/units'
import { formatGrams, quantitiesOf, searchQuantities, type Quantity } from '../glossary/quantities'
import { useIngredients } from '../catalog/CatalogProvider'
import { ErrorState } from '../components/StateCard'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const ROW = cn('flex items-baseline gap-3.5 p-3', ROW_DIVIDER)
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'
const NOTE = 'p-3 text-sm text-muted-foreground'

export function Glossary() {
  return (
    <Page className="pb-10">
      <h1 className="sr-only">Abkürzungen & Mengen</h1>
      <div className="max-w-[640px]">
        <Abbreviations />
        <Quantities />
      </div>
    </Page>
  )
}

function Abbreviations() {
  const mine = useRequest(() => foodly.listMyUnits())
  // null: not chosen yet. Defaults to on, except when there is nothing to filter by: no units (REST before any own
  // recipe was opened) or a failed request, where "on" would only show an empty list.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const own = useMemo(() => (mine.data ? abbreviationsFor(mine.data) : []), [mine.data])
  const onlyMine = chosen ?? !(mine.status === 'error' || (mine.status === 'ready' && own.length === 0))

  const failed = mine.status === 'error' && (
    <p className={NOTE}>Deine Rezepte konnten nicht geladen werden, daher alle Abkürzungen.</p>
  )
  let body
  if (!onlyMine || mine.status === 'error') {
    body = (
      <>
        {failed}
        <AbbreviationList entries={ALL_ABBREVIATIONS} />
      </>
    )
  } else if (mine.status === 'loading') {
    body = <p className={NOTE}>Lädt …</p>
  } else if (own.length === 0) {
    body = <p className={NOTE}>Keine Abkürzungen in deinen Rezepten.</p>
  } else {
    body = <AbbreviationList entries={own} />
  }

  return (
    <section aria-labelledby="glossary-abbr">
      <h2 id="glossary-abbr" className={SECTION_HEADING}>
        Abkürzungen
      </h2>
      <Card className={CARD}>
        <div className={cn(ROW, 'flex-wrap items-center gap-y-2')}>
          <span id="glossary-only-mine" className="min-w-0 flex-1 font-medium">
            Nur aus meinen Rezepten
          </span>
          <TouchSwitch aria-labelledby="glossary-only-mine" checked={onlyMine} onCheckedChange={setChosen} />
        </div>
        {body}
      </Card>
    </section>
  )
}

function AbbreviationList({ entries }: { entries: typeof ALL_ABBREVIATIONS }) {
  return (
    <dl>
      {entries.map((a) => (
        <div key={a.abbr} className={ROW}>
          <dt className="w-16 shrink-0 font-semibold">{a.abbr}</dt>
          <dd className="min-w-0 flex-1 text-muted-foreground">{a.long}</dd>
        </div>
      ))}
    </dl>
  )
}

function Quantities() {
  const [query, setQuery] = useState('')
  const catalog = useIngredients()
  const rows = useMemo(() => quantitiesOf(Object.values(catalog.byId)), [catalog.byId])
  const deferredQuery = useDeferredValue(query)
  const hits = useMemo(() => searchQuantities(rows, deferredQuery), [rows, deferredQuery])

  let body
  if (catalog.status === 'loading') body = <p className={NOTE}>Lädt …</p>
  else if (catalog.status === 'error')
    body = <ErrorState compact title="Zutaten konnten nicht geladen werden" onRetry={catalog.retry} />
  else if (rows.length === 0) body = <p className={NOTE}>Noch keine Mengenangaben im Zutatenkatalog.</p>
  else if (hits.length === 0) body = <p className={NOTE}>Keine Treffer.</p>
  else body = <QuantityTable hits={hits} />

  return (
    <section aria-labelledby="glossary-quantities">
      <h2 id="glossary-quantities" className={SECTION_HEADING}>
        Mengen
      </h2>
      <Card className={CARD}>
        <div className="p-3">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zutat oder Einheit suchen"
            aria-label="Mengen durchsuchen"
          />
        </div>
        {body}
      </Card>
    </section>
  )
}

function QuantityTable({ hits }: { hits: Quantity[] }) {
  return (
    <table className="w-full text-left">
      <thead className="sr-only">
        <tr>
          <th scope="col">Menge</th>
          <th scope="col">Zutat</th>
          <th scope="col" className="text-right">
            Gewicht
          </th>
        </tr>
      </thead>
      <tbody>
        {hits.map((q) => (
          <tr key={`${q.id} ${q.unit}`} className="border-t border-divider">
            <td className="w-16 p-3 font-semibold">1 {q.unit}</td>
            <td className="p-3">{q.ingredient}</td>
            <td className="p-3 text-right text-muted-foreground">{formatGrams(q.grams)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
