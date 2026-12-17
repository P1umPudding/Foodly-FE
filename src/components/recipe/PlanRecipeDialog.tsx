// „Einplanen“ from the recipe detail (#669, spec P7): the planner's dialog, preset with this recipe (fixed), today,
// Abend and „Ich“. After saving, a toast names the day and meal and leads to that week („Ansehen“).
import { useNavigate } from 'react-router'
import { toast } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Recipe } from '../../api/protocol'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { formatDayLabel, parseISODate } from '../../planner/dates'
import { MEAL_LABELS } from '../../planner/grouping'
import { PlanEntryDialog } from '../planner/PlanEntryDialog'

export function PlanRecipeDialog({
  recipe,
  onClose,
  onCloseAutoFocus,
}: {
  recipe: Recipe
  onClose: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const navigate = useNavigate()
  const userId = useCurrentUserId()
  // Failed groups count as none: planning for oneself still works.
  const groups = useRequest(() => foodly.listGroups(), [userId])
  // The dialog takes its preset once, on mount.
  const preset = { date: new Date(), meal: 'dinner' as const, plan: 'me' as const, recipe }

  return (
    <PlanEntryDialog
      open
      preset={preset}
      groups={groups.data ?? []}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onSaved={(entry) => {
        onClose()
        const day = parseISODate(entry.date)
        toast.success(`Eingeplant für ${day ? formatDayLabel(day) : entry.date}, ${MEAL_LABELS[entry.meal]}`, {
          action: { label: 'Ansehen', onClick: () => void navigate(`/planner?view=week&date=${entry.date}`) },
        })
      }}
    />
  )
}
