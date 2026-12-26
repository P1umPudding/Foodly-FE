// The category row above a recipe's title: one tinted chip per category it sits in, then the trigger of the panel
// that adds and removes them ("+" while there are none, a pencil once there are, so removing is findable).
// Shows for every visible recipe, including foreign ones. Someone else's category is only a chip: in one the user
// edits the panel can tick it, too (#885).
import { Link } from 'react-router'
import { Pencil, Plus } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import { useCategories } from '../../catalog/CatalogProvider'
import { categoryColorVars } from '../../lib/categoryColor'
import { recipeCategories } from '../../list/rowData'
import { categoryPageHref } from '../shell/nav'
import { ResponsivePanel } from '../ResponsivePanel'
import { TriggerButton } from '../TriggerButton'
import { FOCUS_RING } from '../focusRing'
import { CategoryAssignPanel } from './CategoryAssignPanel'
import { SharedCategoryIcon } from './SharedCategoryIcon'
import { useCategoryAssign } from './useCategoryAssign'
import { canAddTo } from '../../api/views'
import type { Recipe } from '../../api/protocol'

export function RecipeCategoryChips({ recipe }: { recipe: Recipe }) {
  const categories = useCategories()
  const assign = useCategoryAssign({ kind: 'recipe', recipeId: recipe.id }, categories.list)
  const ready = categories.status === 'ready'
  const cats = ready ? recipeCategories(recipe, categories.list) : []
  const editable = cats.some(canAddTo)
  const triggerText = !ready ? null : !editable ? 'Zu Kategorie hinzufügen' : 'Kategorien'
  const TriggerIcon = editable ? Pencil : Plus

  // Always rendered, also while loading, so the title doesn't jump down once the categories arrive.
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {cats.map((c) => (
        <Link
          key={c.id}
          to={categoryPageHref(c.id)}
          {...categoryColorVars(c)}
          className={cn(
            FOCUS_RING,
            'inline-flex h-5.5 items-center gap-1 rounded-sm bg-cat-soft px-2 text-xs font-semibold whitespace-nowrap text-cat-ink focus-visible:ring-ring/50 phone:h-auto phone:min-h-10',
          )}
        >
          {/* Mockup: no symbol slot, the name alone, until categories can carry a symbol (B11). */}
          {c.name}
          <SharedCategoryIcon category={c} className="size-3" />
        </Link>
      ))}
      <ResponsivePanel
        open={assign.open}
        onOpenChange={assign.onOpenChange}
        trigger={
          <TriggerButton
            variant="outline"
            size="xs2"
            // With its text showing, the text is the name (label in name, WCAG 2.5.3).
            aria-label={triggerText ? undefined : 'Kategorien ändern'}
            // Mockup `.add-cat`: 22 px like the chips, dashed in the stronger border. buttonVariants' own dark:
            // border/background would survive the merge, hence the dark: overrides. Phones get the 40 px tap target.
            className="h-5.5 gap-1 rounded-sm border-dashed border-border-strong bg-transparent px-[7px] text-xs font-medium text-muted-foreground shadow-none phone:h-auto phone:min-h-10 dark:border-border-strong dark:bg-transparent"
          >
            <TriggerIcon aria-hidden className="size-3" />
            {triggerText}
          </TriggerButton>
        }
        popover={{ align: 'start', className: 'w-72', 'aria-label': 'Kategorien' }}
        sheet={{ title: 'Kategorien', description: 'Dem Rezept Kategorien zuordnen' }}
      >
        {(variant) => <CategoryAssignPanel categories={categories} assign={assign} variant={variant} />}
      </ResponsivePanel>
    </div>
  )
}
