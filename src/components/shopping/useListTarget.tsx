// Which list the takeover goes to, for „Auf Einkaufsliste“ on a recipe (#826) and „Einkaufsliste erstellen“ in the
// planner (#862): one of the lists, or a new one, which exists only once the items are sent.
import { useId, useState } from 'react'
import { Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@postxl/ui-components'
import { ApiError } from '../../api'
import type { Group, ShoppingListId } from '../../api/protocol'
import { SHOPPING_LIST_NAME_MAX } from '../../api/shopping'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { userErrorText } from '../../lib/errorMessage'
import type { PlanTarget } from '../../planner/urlState'
import { createOnce } from '../../shopping/createOnce'
import { listToOpen, nameProblem } from '../../shopping/lists'
import { maybeStored } from '../../shopping/sendItems'
import { useShoppingLists } from '../../shopping/useShoppingLists'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import type { TakeoverPlanSource, TakeoverTarget } from './TakeoverDialog'

const NEW = 'new'

export function useListTarget({
  groups,
  preferNew = false,
  newName,
}: {
  groups: Group[]
  /** „Neue Liste“ is an option and preselected; without it a new list is only the way out when there is none. */
  preferNew?: boolean
  /** The new list's name until the person types one. */
  newName: (source: TakeoverPlanSource) => string
}): { target: TakeoverTarget; drop: (id: ShoppingListId) => void } {
  const id = useId()
  const userId = useCurrentUserId()
  const lists = useShoppingLists(userId)
  const [chosen, setChosen] = useState<ShoppingListId | typeof NEW | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  // Creating broke off without an answer: the next try is about the same list, so it can be recognised.
  const [unsure, setUnsure] = useState(false)

  const all = lists.data ?? []
  const listId = all.find((l) => l.id === chosen)?.id ?? (preferNew ? null : listToOpen(userId, all))
  const wanted = (source: TakeoverPlanSource): { name: string; owner: PlanTarget } => ({
    name: typed ?? newName(source),
    owner: preferNew ? source.plan : 'me',
  })

  const resolve = async (source: TakeoverPlanSource) => {
    if (listId !== null) {
      // From now on this one: the preselection may change under the dialog (another tab opens another list).
      setChosen(listId)
      return listId
    }
    const { name, owner } = wanted(source)
    try {
      const list = await createOnce(
        { name: name.trim(), ...(owner === 'me' ? {} : { groupId: owner }) },
        all.map((l) => l.id),
      )
      lists.put(list)
      setChosen(list.id)
      setUnsure(false)
      return list.id
    } catch (e) {
      if (preferNew) setUnsure(maybeStored(e))
      if (e instanceof ApiError && e.status === 404) throw new Error('Diese Gruppe gibt es nicht mehr.')
      // Shows a list that was created all the same.
      if (maybeStored(e) && !preferNew) lists.reload()
      throw e
    }
  }

  const groupName = (groupId: PlanTarget | null) => groups.find((g) => g.id === groupId)?.name

  const field = (locked: boolean, source: TakeoverPlanSource) => {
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
    const { name, owner } = wanted(source)
    const problem = nameProblem(name)
    const ownerText =
      owner === 'me' ? 'Sie wird für dich angelegt.' : `Sie gehört der Gruppe „${groupName(owner) ?? 'Gruppe'}“.`
    return (
      <div className="flex flex-col gap-3">
        {all.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-list`}>Liste</Label>
            <Select
              value={String(listId ?? NEW)}
              onValueChange={(v) => setChosen(v === NEW ? NEW : Number(v))}
              disabled={locked}
            >
              <SelectTrigger id={`${id}-list`} className="w-full touch:h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {preferNew && (
                  <SelectItem value={NEW} className="touch:min-h-10">
                    Neue Liste
                  </SelectItem>
                )}
                {all.map((l) => {
                  const group = groupName(l.groupId)
                  return (
                    <SelectItem key={l.id} value={String(l.id)} className="touch:min-h-10">
                      {group ? `${l.name} · ${group}` : l.name}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>
        )}
        {listId === null && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-name`}>{all.length > 0 ? 'Name der neuen Liste' : 'Neue Liste'}</Label>
            <Input
              id={`${id}-name`}
              value={name}
              onChange={(e) => setTyped(e.target.value)}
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
                  : preferNew
                    ? ownerText
                    : 'Du hast noch keine Liste. Sie wird für dich angelegt.'}
            </p>
          </div>
        )}
      </div>
    )
  }

  const nameOk = typed === null || nameProblem(typed) === null
  return {
    target: { ready: lists.status === 'ready' && (listId !== null || nameOk), unsure, resolve, field },
    drop: lists.drop,
  }
}
