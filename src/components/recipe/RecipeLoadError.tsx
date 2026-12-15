// The card when a recipe can't be loaded, shared by the detail page, cook mode and the editor (#433).
// A 403 is final (the recipe isn't shared with this user), so a retry would never help: it gets its own state with
// only a way to the list. "Not found" and "server unreachable" stay one neutral card with a retry, on purpose (#268).
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Lock } from 'lucide-react'
import { Button } from '@postxl/ui-components'
import { ApiError } from '../../api'
import { EmptyState, ErrorState } from '../StateCard'

export function RecipeLoadError({
  error,
  onRetry,
  extraAction,
  replace = false,
}: {
  error: Error | null
  onRetry: () => void
  // A way out next to the retry. A 403 card ignores it and always brings its own link to the list.
  extraAction?: ReactNode
  // Cook mode: leaving must not put a cook mode with nothing to show back in the history.
  replace?: boolean
}) {
  if (error instanceof ApiError && error.status === 403) {
    return (
      <EmptyState
        icon={Lock}
        title="Kein Zugriff"
        description={
          <>
            <p>Dieses Rezept wurde nicht mit dir geteilt.</p>
            {/* For a shared link (#513). The owner's name isn't known on a 403, so the hint can't name them. */}
            <p className="mt-1">
              Bitte die Person, die dir den Link geschickt hat, dich im Rezept unter „Teilen“ hinzuzufügen.
            </p>
          </>
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/recipes" replace={replace}>
              Zur Liste
            </Link>
          </Button>
        }
      />
    )
  }
  return (
    <ErrorState
      title="Rezept konnte nicht geladen werden"
      description="Vielleicht wurde es gelöscht, oder der Server ist gerade nicht erreichbar."
      onRetry={onRetry}
      extraAction={extraAction}
    />
  )
}
