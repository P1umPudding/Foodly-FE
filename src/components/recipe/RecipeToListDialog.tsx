// „Auf Einkaufsliste“ from the recipe detail (#826): the takeover's preview for this recipe in the size set there, with
// the list to put it on. Without any list it creates a personal one.
import { useId, useState } from 'react'
import { Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Recipe, ShoppingListId } from '../../api/protocol'
import { SHOPPING_LIST_NAME_MAX } from '../../api/shopping'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { userErrorText } from '../../lib/errorMessage'
import { listToOpen, nameProblem } from '../../shopping/lists'
import { maybeStored } from '../../shopping/sendItems'
import { useShoppingLists } from '../../shopping/useShoppingLists'
import { TakeoverDialog } from '../shopping/TakeoverDialog'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'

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
  const id = useId()
  const userId = useCurrentUserId()
  const lists = useShoppingLists(userId)
  // Failed groups count as none: a group's list then stands there without the group's name.
  const groups = useRequest(() => foodly.listGroups(), [userId]).data ?? []
  const [chosen, setChosen] = useState<ShoppingListId | null>(null)
  const [name, setName] = useState('Einkaufsliste')
  // Taken once, on opening.
  const [source] = useState({ recipe, factor })

  const all = lists.data ?? []
  const listId = all.find((l) => l.id === chosen)?.id ?? listToOpen(userId, all)
  const problem = nameProblem(name)

  const resolve = async () => {
    if (listId !== null) {
      // From now on this one: the preselection may change under the dialog (another tab opens another list).
      setChosen(listId)
      return listId
    }
    try {
      const created = await foodly.shopping.create({ name: name.trim() })
      lists.put(created)
      setChosen(created.id)
      return created.id
    } catch (e) {
      // Without an answer it may exist all the same: a second try must not create another one.
      if (maybeStored(e)) lists.reload()
      throw e
    }
  }

  const label = (l: (typeof all)[number]) => {
    const group = groups.find((g) => g.id === l.groupId)
    return group ? `${l.name} · ${group.name}` : l.name
  }

  const field = (locked: boolean) => {
    if (lists.status === 'loading') return <Skeleton className="h-9 w-full" />
    if (lists.status === 'error')
      return (
        <ErrorState
          compact
          title="Listen konnten nicht geladen werden"
          description={userErrorText(lists.error)}
          onRetry={lists.reload}
        />
      )
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{all.length > 0 ? 'Liste' : 'Neue Liste'}</Label>
        {all.length > 0 ? (
          <Select value={String(listId)} onValueChange={(v) => setChosen(Number(v))} disabled={locked}>
            <SelectTrigger id={id} className="w-full touch:h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {all.map((l) => (
                <SelectItem key={l.id} value={String(l.id)} className="touch:min-h-10">
                  {label(l)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <>
            <Input
              id={id}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              disabled={locked}
              aria-invalid={problem !== null || undefined}
              aria-describedby={`${id}-hint`}
              className="touch:h-10"
            />
            <p id={`${id}-hint`} className={problem ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
              {problem === 'empty'
                ? 'Gib der Liste einen Namen.'
                : problem === 'tooLong'
                  ? `Höchstens ${SHOPPING_LIST_NAME_MAX} Zeichen.`
                  : 'Du hast noch keine Liste. Sie wird für dich angelegt.'}
            </p>
          </>
        )}
      </div>
    )
  }

  return (
    <TakeoverDialog
      open
      onClose={onClose}
      source={source}
      target={{ ready: lists.status === 'ready' && (listId !== null || problem === null), resolve, field }}
      onListGone={lists.drop}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}
