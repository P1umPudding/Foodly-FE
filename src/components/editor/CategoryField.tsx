// „Kategorien“ in the editor (#637): the user's own categories the recipe sits in, as tinted chips with ✕, and „+
// Kategorie“, which opens the same panel as the detail's chips (popover, on phones a sheet). Categories are never part of
// the recipe body: a saved recipe is assigned at once, a new one keeps a local pick until Anlegen. Someone else's category
// the recipe sits in has no ✕ (#878).
import { useId } from 'react'
import { Plus, X } from 'lucide-react'
import { Button, Label } from '@postxl/ui-components'
import { useCategories } from '../../catalog/CatalogProvider'
import { categoryColorVars } from '../../lib/categoryColor'
import { isOwnCategory } from '../../api/views'
import { CategoryAssignPanel } from '../category/CategoryAssignPanel'
import { SharedCategoryIcon } from '../category/SharedCategoryIcon'
import { useCategoryAssign, type AssignTarget } from '../category/useCategoryAssign'
import { ResponsivePanel } from '../ResponsivePanel'
import { TriggerButton } from '../TriggerButton'

export function CategoryField({ target, disabled = false }: { target: AssignTarget; disabled?: boolean }) {
  const categories = useCategories()
  const assign = useCategoryAssign(target, categories.list)
  const labelId = useId()
  const chosen = categories.status === 'ready' ? categories.list.filter(assign.checked) : []

  return (
    <div className="flex flex-col gap-1.5">
      <Label id={labelId}>Kategorien</Label>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-1.5">
        {chosen.map((c) => (
          <span
            key={c.id}
            {...categoryColorVars(c)}
            className="inline-flex h-[22px] max-w-full min-w-0 items-center gap-1 rounded-sm bg-cat-soft pr-1 pl-2 text-xs font-semibold text-cat-ink"
          >
            <span className="truncate">{c.name}</span>
            <SharedCategoryIcon category={c} className="mr-1 size-3" />
            {isOwnCategory(c) && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${c.name} entfernen`}
                disabled={disabled || assign.pending.has(c.id) || assign.creating}
                // The hit area grows past the 22 px chip on touch (design.md §7) without growing the chip.
                className="relative size-4 shrink-0 rounded-sm text-cat-ink after:absolute after:-inset-1 touch:after:-inset-3"
                onClick={() => assign.toggle(c)}
              >
                <X className="size-3" />
              </Button>
            )}
          </span>
        ))}
        <ResponsivePanel
          open={assign.open}
          onOpenChange={assign.onOpenChange}
          trigger={
            <TriggerButton
              variant="outline"
              size="xs2"
              disabled={disabled}
              // Like the detail's „+“ chip (mockup `.add-cat`), dashed in the stronger border; 40 px tap target on phones.
              className="h-5.5 gap-1 rounded-sm border-dashed border-border-strong bg-transparent px-[7px] text-xs font-medium text-muted-foreground shadow-none phone:h-auto phone:min-h-10 dark:border-border-strong dark:bg-transparent"
            >
              <Plus aria-hidden className="size-3" />
              Kategorie
            </TriggerButton>
          }
          popover={{ align: 'start', className: 'w-72', 'aria-label': 'Kategorien' }}
          sheet={{ title: 'Kategorien', description: 'Dem Rezept Kategorien zuordnen' }}
        >
          {(variant) => <CategoryAssignPanel categories={categories} assign={assign} variant={variant} />}
        </ResponsivePanel>
      </div>
      {/* A ✕ that failed: the panel is closed, so the error shows here. */}
      {assign.error && !assign.open && (
        <p role="alert" className="text-sm text-destructive">
          {assign.error.text}
        </p>
      )}
    </div>
  )
}
