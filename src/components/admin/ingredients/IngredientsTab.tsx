// „Zutaten“ on the admin page (#529, spec docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md): free-text
// ingredient lines („Freitexte“) and the use of catalog entries („Gemappt“). The view is in the URL (`?view=mapped`);
// „Freitexte“ is the default and leaves the parameter out. Loaded lazily, only admins ever open it.
import { Carrot, Hourglass } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { foodly } from '../../../api'
import { useRequest } from '../../../hooks/useRequest'
import { userErrorText } from '../../../lib/errorMessage'
import { GroupRowsSkeleton } from '../../group/GroupRows'
import { Segment } from '../../list/Segment'
import { EmptyState, ErrorState } from '../../StateCard'
import { useReportAdminOnly } from '../adminOnly'

const VIEWS = [
  { value: 'texts', label: 'Freitexte' },
  { value: 'mapped', label: 'Gemappt' },
] as const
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
              if (next === 'texts') out.delete('view')
              else out.set('view', next)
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
      {/* Keyed by view: each view loads its own data and starts from loading. */}
      <ViewContent key={view} view={view} />
    </div>
  )
}

function ViewContent({ view }: { view: IngredientsView }) {
  const onAdminOnly = useReportAdminOnly()
  const { status, data, error, reload } = useRequest<unknown[]>(
    () =>
      (view === 'texts' ? foodly.admin.ingredientTexts() : foodly.admin.ingredientUsage()).catch((e: unknown) => {
        onAdminOnly(e)
        throw e
      }),
    [],
  )

  return (
    <div aria-busy={status === 'loading'}>
      {status === 'loading' && <GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />}
      {status === 'error' && (
        <ErrorState
          title={view === 'texts' ? 'Freitexte konnten nicht geladen werden' : 'Zutaten konnten nicht geladen werden'}
          description={userErrorText(error)}
          onRetry={reload}
        />
      )}
      {status === 'ready' && data?.length === 0 && (
        <EmptyState
          icon={Carrot}
          title={view === 'texts' ? 'Keine Freitext-Zutaten – alles ist verknüpft.' : 'Noch keine verknüpften Zutaten.'}
        />
      )}
      {status === 'ready' && data !== null && data.length > 0 && (
        <EmptyState
          icon={Hourglass}
          title="Kommt bald"
          description={view === 'texts' ? `${data.length} Freitexte geladen.` : `${data.length} Zutaten geladen.`}
        />
      )}
    </div>
  )
}
