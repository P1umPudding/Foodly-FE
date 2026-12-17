// „Zutaten“ on the admin page (#529, spec docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md): free-text
// ingredient lines („Freitexte“) and the use of catalog entries („Gemappt“). The view is in the URL (`?view=mapped`);
// „Freitexte“ is the default and leaves the parameter out; `sort`, `dir` and `cat` belong to a view. Loaded lazily, only
// admins ever open it.
import { useSearchParams } from 'react-router'
import { Segment } from '../../list/Segment'
import { MappedView } from './MappedView'
import { TextsView } from './TextsView'

const VIEWS = [
  { value: 'texts', label: 'Freitexte' },
  { value: 'mapped', label: 'Gemappt' },
] as const
// The parameters of the views; they go when the view or the admin tab changes.
export const VIEW_PARAMS = ['view', 'sort', 'dir', 'cat']

export type IngredientsView = (typeof VIEWS)[number]['value']

export const ingredientsView = (value: string | null): IngredientsView => (value === 'mapped' ? 'mapped' : 'texts')

export function IngredientsTab() {
  const [params, setParams] = useSearchParams()
  const view = ingredientsView(params.get('view'))

  return (
    <div className="flex flex-col gap-3">
      <Segment<IngredientsView>
        aria-label="Ansicht"
        value={view}
        onChange={(next) =>
          setParams(
            (prev) => {
              const out = new URLSearchParams(prev)
              // Sorting and filter belong to one view.
              VIEW_PARAMS.forEach((p) => out.delete(p))
              if (next === 'mapped') out.set('view', next)
              return out
            },
            { replace: true },
          )
        }
        withLabels
        full
        itemClassName="h-8 touch:h-10"
        options={[...VIEWS]}
      />
      {view === 'texts' ? <TextsView /> : <MappedView />}
    </div>
  )
}
