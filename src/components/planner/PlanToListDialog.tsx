// „Einkaufsliste erstellen“ from the planner's week (#862): „Zutaten aus dem Plan“ for the shown week and plan, onto a
// new list by default.
import type { Group, MealPlanRange } from '../../api/protocol'
import { parseISODate } from '../../planner/dates'
import type { PlanTarget } from '../../planner/urlState'
import { TakeoverDialog } from '../shopping/TakeoverDialog'
import { useListTarget } from '../shopping/useListTarget'

const day = (iso: string) => {
  const date = parseISODate(iso)
  return date && `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.`
}

// „Einkauf 21.12. – 27.12.“
function listName({ from, to }: MealPlanRange): string {
  const days = [...new Set([day(from), day(to)])].filter(Boolean)
  return ['Einkauf', days.join(' – ')].join(' ').trim()
}

export function PlanToListDialog({
  range,
  plan,
  groups,
  onClose,
  onCloseAutoFocus,
}: {
  range: MealPlanRange
  plan: PlanTarget
  groups: Group[]
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const { target, drop } = useListTarget({ groups, preferNew: true, newName: (source) => listName(source.range) })
  return (
    <TakeoverDialog
      open
      onClose={onClose}
      source="plan"
      range={range}
      plan={plan}
      groups={groups}
      target={target}
      onListGone={drop}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}
