// The phone's title: the open list's name with ▾, which opens a sheet with every list and „Neue Liste“.
import { useRef, useState, type Ref } from 'react'
import { Button, SheetTrigger } from '@postxl/ui-components'
import { ChevronDown, Plus } from 'lucide-react'
import type { Group, ShoppingListId } from '../../api/protocol'
import type { useShoppingLists } from '../../shopping/useShoppingLists'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { ErrorState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { ShoppingListRows } from './ShoppingListRows'
import { ListsSkeleton } from './ShoppingSkeleton'

export function ListSwitcher({
  triggerRef,
  name,
  lists,
  groups,
  current,
  offline,
  onNew,
}: {
  triggerRef: Ref<HTMLButtonElement>
  name: string
  lists: ReturnType<typeof useShoppingLists>
  groups: Group[]
  current: ShoppingListId | null
  offline: boolean
  onNew: () => void
}) {
  const [open, setOpen] = useState(false)
  // „Neue Liste“ opens its own sheet once this one is gone; both at once would fight over the focus (ResponsiveMenu).
  const wantsNew = useRef(false)
  return (
    <BottomSheetRoot open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <TriggerButton
          ref={triggerRef}
          variant="bare"
          aria-label={`${name}, Liste wechseln`}
          className="flex min-h-11 max-w-full items-center gap-1 text-left"
        >
          <span className="min-w-0 truncate">{name}</span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </TriggerButton>
      </SheetTrigger>
      <BottomSheet
        expandable
        title="Einkaufslisten"
        description="Liste wechseln oder eine neue anlegen"
        onCloseAutoFocus={(e) => {
          if (!wantsNew.current) return
          wantsNew.current = false
          e.preventDefault()
          onNew()
        }}
      >
        <div className="flex flex-col gap-3">
          {lists.status === 'loading' && <ListsSkeleton />}
          {lists.status === 'error' && (
            <ErrorState compact title="Listen konnten nicht geladen werden" onRetry={lists.reload} />
          )}
          {lists.status === 'ready' && (
            <ShoppingListRows lists={lists.data} groups={groups} current={current} onSelect={() => setOpen(false)} />
          )}
          <Button
            variant="outline"
            className="h-11 gap-1.5"
            disabled={offline}
            onClick={() => {
              wantsNew.current = true
              setOpen(false)
            }}
          >
            <Plus aria-hidden className="size-4" />
            Neue Liste
          </Button>
          {offline && <p className="text-sm text-muted-foreground">Listen anlegen ist offline nicht möglich.</p>}
        </div>
      </BottomSheet>
    </BottomSheetRoot>
  )
}
