// The profile's „Daten“ section: recipes as a file, out (#646) and in (#647).
import { Suspense, lazy, useRef, useState } from 'react'
import { Card, cn } from '@postxl/ui-components'
import { ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import { NEW_RECIPE_IMPORT_FILE } from '../NewRecipeMenu'
import { ROW_DIVIDER } from '../rowDivider'
import { TriggerButton } from '../TriggerButton'

const ROW = cn(
  'flex w-full cursor-pointer items-center gap-3.5 rounded-md p-3 text-left font-medium hover:bg-hover',
  ROW_DIVIDER,
)

const ExportRecipesDialog = lazy(() =>
  import('../export/ExportRecipesDialog').then((m) => ({ default: m.ExportRecipesDialog })),
)

export function RecipeData() {
  const navigate = useNavigate()
  const [exporting, setExporting] = useState(false)
  const exportRow = useRef<HTMLButtonElement>(null)
  return (
    <section aria-labelledby="profile-data">
      <h2 id="profile-data" className="mb-2 text-xs font-semibold text-subtle-foreground">
        Daten
      </h2>
      <Card className="mb-5 gap-0 px-1 py-0.5">
        <TriggerButton ref={exportRow} variant="bare" className={ROW} onClick={() => setExporting(true)}>
          <span className="flex-1">Rezepte exportieren</span>
          <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
        </TriggerButton>
        <TriggerButton variant="bare" className={ROW} onClick={() => void navigate(NEW_RECIPE_IMPORT_FILE)}>
          <span className="flex-1">Rezepte importieren</span>
          <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
        </TriggerButton>
      </Card>
      {exporting && (
        <Suspense fallback={null}>
          <ExportRecipesDialog
            onClose={() => setExporting(false)}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              exportRow.current?.focus()
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
