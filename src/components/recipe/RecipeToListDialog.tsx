// „Auf Einkaufsliste“ from the recipe detail (#826): the takeover's preview for this recipe in the size set there, with
// the list to put it on. Without any list it creates a personal one.
import { useState } from 'react'
import { foodly } from '../../api'
import type { Recipe } from '../../api/protocol'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { TakeoverDialog } from '../shopping/TakeoverDialog'
import { useListTarget } from '../shopping/useListTarget'

export function RecipeToListDialog({
  recipe,
  factor,
  onClose,
  onCloseAutoFocus,
}: {
  recipe: Recipe
  factor: number
  onClose: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const userId = useCurrentUserId()
  // Failed groups count as none: a group's list then stands there without the group's name.
  const groups = useRequest(() => foodly.listGroups(), [userId]).data ?? []
  const { target, drop } = useListTarget({ groups, newName: () => 'Einkaufsliste' })
  // Taken once, on opening.
  const [source] = useState({ recipe, factor })

  return (
    <TakeoverDialog
      open
      onClose={onClose}
      source={source}
      target={target}
      onListGone={drop}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}
