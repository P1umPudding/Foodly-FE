// Panel content behind the "+" chip of the recipe detail: tick the categories the recipe sits in, or create one.
// Offers those the user may fill: their own and shared ones they edit (#885).
// Shared by the detail's chips and the editor's field; the state lives in `useCategoryAssign` (see there).
import { useEffect, useId, useRef, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button, Input, cn } from '@postxl/ui-components'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import { FilterCheckRow } from '../list/filters/FilterCheckRow'
import { CategoryLabel } from '../list/filters/CategoryFilter'
import { categoryColorVars } from '../../lib/categoryColor'
import { useOffline } from '../../hooks/useOffline'
import type { useCategories } from '../../catalog/CatalogProvider'
import type { PanelVariant } from '../ResponsivePanel'
import type { CategoryAssign } from './useCategoryAssign'
import type { UserCategory } from '../../api/protocol'
import { canAddTo } from '../../api/views'
import { REMOVE_LOCKED_TEXT } from '../../api/categoryErrors'
import { CategoryAudience, hasAudience } from './CategoryAudience'
import { userErrorText } from '../../lib/errorMessage'

// The name limit of the categories spec (same as the category dialog, K3).
const MAX_NAME = 60

export function CategoryAssignPanel({
  categories,
  assign,
  variant,
}: {
  categories: ReturnType<typeof useCategories>
  assign: CategoryAssign
  variant: PanelVariant
}) {
  const { list, status, error, retry } = categories
  // Retry swaps the alert for the skeleton, which would drop focus to <body>: the wrapper holds it while loading,
  // then hands it to the first control (a checkbox, or the retry button again).
  const root = useRef<HTMLDivElement>(null)
  const onRetry = () => {
    root.current?.focus()
    retry()
  }
  useEffect(() => {
    if (status !== 'loading' && root.current && document.activeElement === root.current) {
      root.current.querySelector<HTMLElement>('input, button')?.focus()
    }
  }, [status])

  return (
    <div ref={root} tabIndex={-1} className="outline-none">
      {status === 'loading' ? (
        <div className="space-y-2" aria-busy>
          <span className="sr-only">Kategorien werden geladen</span>
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-2/3" />
        </div>
      ) : status === 'error' ? (
        <ErrorState
          compact
          title="Kategorien konnten nicht geladen werden"
          description={userErrorText(error)}
          onRetry={onRetry}
        />
      ) : (
        <AssignList list={list.filter(canAddTo)} assign={assign} variant={variant} />
      )}
    </div>
  )
}

function AssignList({
  list,
  assign,
  variant,
}: {
  list: UserCategory[]
  assign: CategoryAssign
  variant: PanelVariant
}) {
  return (
    <div className="space-y-3">
      {list.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">Noch keine Kategorien</p>
      ) : (
        // The sheet scrolls itself; only the popover needs a cap.
        <div className={cn('space-y-0.5', variant === 'popover' && 'max-h-72 overflow-y-auto')}>
          {list.map((c) => (
            <FilterCheckRow
              key={c.id}
              checked={assign.checked(c)}
              onToggle={() => assign.toggle(c)}
              locked={!assign.canToggle(c)}
              note={
                !assign.canToggle(c) ? (
                  REMOVE_LOCKED_TEXT
                ) : assign.addsLater(c) && hasAudience(c) ? (
                  <CategoryAudience category={c} />
                ) : undefined
              }
              busy={assign.pending.has(c.id) || assign.creating}
              {...categoryColorVars(c)}
            >
              <CategoryLabel name={c.name} category={c} />
            </FilterCheckRow>
          ))}
        </div>
      )}
      {assign.error && (
        <p role={assign.error.live ? 'alert' : undefined} className="px-1 text-sm text-destructive">
          {assign.error.text}
        </p>
      )}
      <CreateCategoryForm assign={assign} />
    </div>
  )
}

function CreateCategoryForm({ assign }: { assign: CategoryAssign }) {
  const input = useRef<HTMLInputElement>(null)
  // Creating needs the server (docs/architecture.md §1); assigning existing categories above is queued offline.
  const offline = useOffline()
  const offlineHintId = useId()
  // aria-disabled and readOnly instead of disabled: a disabled control under the focus would drop it to <body>.
  const blocked = assign.newName.trim() === '' || assign.creating || offline

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (blocked) return
    if (await assign.createAndAssign()) input.current?.focus()
  }

  return (
    <div className="space-y-1.5">
      <form className="flex items-center gap-2" onSubmit={(e) => void onSubmit(e)}>
        <Input
          ref={input}
          value={assign.newName}
          onChange={(e) => assign.setNewName(e.target.value)}
          readOnly={assign.creating || offline}
          aria-describedby={offline ? offlineHintId : undefined}
          maxLength={MAX_NAME}
          placeholder="Neue Kategorie"
          aria-label="Neue Kategorie"
          className="min-w-0 flex-1"
        />
        <Button
          type="submit"
          size="sm"
          aria-disabled={blocked || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          // postxl only dims `disabled:`; aria-disabled needs the same look.
          className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {assign.creating && <Loader2 aria-hidden className="size-4 animate-spin" />}
          Anlegen
        </Button>
      </form>
      {offline && (
        <p id={offlineHintId} className="px-1 text-sm text-muted-foreground">
          Kategorie anlegen ist offline nicht möglich.
        </p>
      )}
    </div>
  )
}
