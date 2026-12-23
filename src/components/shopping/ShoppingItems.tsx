// The items of the open list (#824): the open ones by supermarket area, the ticked ones below under „Erledigt“, with
// the dialogs to add, edit and clear them. The page keys it by list, so its dialogs go with the list.
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button } from '@postxl/ui-components'
import { CalendarDays, Plus, ShoppingCart, type LucideIcon } from 'lucide-react'
import type { Group, ShoppingItem, ShoppingItemId, ShoppingList } from '../../api/protocol'
import { recipeCount, sectionItems } from '../../shopping/items'
import type { useShoppingList } from '../../shopping/useShoppingList'
import { EmptyState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { ClearCheckedDialog } from './ClearCheckedDialog'
import { ShoppingItemDialog } from './ShoppingItemDialog'
import { ShoppingItemRow } from './ShoppingItemRow'
import { TakeoverDialog } from './TakeoverDialog'

// `item` outlives `open` for the exit animation; `key` is new per opening.
type DialogState = { kind: 'item' | 'clear' | 'recipe' | 'plan'; item: ShoppingItem | null; open: boolean; key: number }

// postxl's Checkbox may put the attribute on its input or around it.
const itemBox = (id: ShoppingItemId | string) => `input[data-item="${id}"], [data-item="${id}"] input`

export function ShoppingItems({
  list,
  groups,
  offline,
  canTick,
  tickHintId,
  actions,
  onFocusLost,
}: {
  list: ShoppingList
  groups: Group[]
  /** Nothing but ticking works. */
  offline: boolean
  canTick: boolean
  /** The text that says why ticking is off. */
  tickHintId: string | undefined
  actions: Pick<
    ReturnType<typeof useShoppingList>,
    'put' | 'markGone' | 'dropItem' | 'itemGone' | 'setChecked' | 'ticksSaved'
  >
  /** A dialog closed because the whole list is gone, and this component with it. */
  onFocusLost: () => void
}) {
  const { open, done } = sectionItems(list.items)
  const recipes = recipeCount(list.items)

  const root = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const recipeButton = useRef<HTMLButtonElement>(null)
  const planButton = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const openings = useRef(0)
  const openDialog = (kind: DialogState['kind'], item: ShoppingItem | null) =>
    setDialog({ kind, item, open: true, key: ++openings.current })
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    const edited = dialog?.item && root.current?.querySelector<HTMLElement>(`[data-edit-item="${dialog.item.id}"]`)
    const opener = { item: addButton, clear: clearButton, recipe: recipeButton, plan: planButton }[
      dialog?.kind ?? 'item'
    ]
    const target = edited || opener.current || addButton.current
    if (target) target.focus()
    else onFocusLost()
  }

  // A ticked row moves to another section, which drops its focus; the keyboard goes on with the row after it.
  // Someone else's tick moves or removes a focused row too: focus follows it, or goes to „+ Artikel“.
  const nextFocus = useRef<ShoppingItemId | null>(null)
  const focused = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (nextFocus.current === null) {
      if (focused.current === null || document.activeElement !== document.body) return
      const row = root.current?.querySelector<HTMLElement>(focused.current)
      ;(row ?? addButton.current)?.focus({ preventScroll: true })
      return
    }
    root.current?.querySelector<HTMLElement>(itemBox(nextFocus.current))?.focus()
    nextFocus.current = null
  })
  const toggle = (item: ShoppingItem) => {
    const order = [...open.flatMap((s) => s.items), ...done]
    const at = order.findIndex((i) => i.id === item.id)
    nextFocus.current = (order[at + 1] ?? order[at - 1] ?? item).id
    actions.setChecked(list.id, item, !item.checked)
  }
  const rows = (items: ShoppingItem[]) =>
    items.map((item) => (
      <ShoppingItemRow
        key={item.id}
        item={item}
        shared={list.groupId !== null}
        offline={offline}
        canTick={canTick}
        tickHintId={tickHintId}
        onToggle={() => toggle(item)}
        onEdit={() => openDialog('item', item)}
      />
    ))

  return (
    <div
      ref={root}
      className="flex flex-col gap-5"
      onFocus={(e) => {
        const { item, editItem } = (e.target.closest<HTMLElement>('[data-item], [data-edit-item]') ?? e.target).dataset
        // Any other element (the clear button) has no new place to follow to.
        focused.current = item ? itemBox(item) : editItem ? `[data-edit-item="${editItem}"]` : '[data-item=""]'
      }}
      // Not called for an element React removes: exactly then the focus is to be placed anew.
      onBlur={() => {
        focused.current = null
      }}
    >
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm text-muted-foreground tabular-nums">
          {recipes > 0 && `Erstellt aus ${recipes} ${recipes === 1 ? 'Rezept' : 'Rezepten'}`}
        </p>
        {/* aria-disabled offline, not disabled: focus returns here when a dialog closes. */}
        <div className="flex flex-wrap items-center gap-2">
          <ToolbarButton triggerRef={addButton} icon={Plus} offline={offline} onClick={() => openDialog('item', null)}>
            Artikel
          </ToolbarButton>
          <ToolbarButton
            triggerRef={recipeButton}
            icon={Plus}
            offline={offline}
            onClick={() => openDialog('recipe', null)}
          >
            Rezept
          </ToolbarButton>
          <ToolbarButton
            triggerRef={planButton}
            icon={CalendarDays}
            offline={offline}
            onClick={() => openDialog('plan', null)}
          >
            Aus dem Plan
          </ToolbarButton>
        </div>
      </div>

      {list.items.length === 0 && (
        <EmptyState
          icon={ShoppingCart}
          title="Noch keine Artikel"
          description="Was hier steht, kannst du beim Einkaufen abhaken."
          action={
            <Button size="sm" disabled={offline} onClick={() => openDialog('item', null)}>
              Artikel hinzufügen
            </Button>
          }
        />
      )}
      {open.map((s) => (
        <Section key={s.category} title={s.label}>
          {rows(s.items)}
        </Section>
      ))}
      {done.length > 0 && open.length === 0 && <p className="text-sm">Alles erledigt.</p>}
      {done.length > 0 && (
        <Section
          title="Erledigt"
          action={
            <TriggerButton
              ref={clearButton}
              variant="ghost"
              size="sm"
              disabled={offline}
              className="touch:h-11"
              onClick={() => openDialog('clear', null)}
            >
              Erledigte entfernen
            </TriggerButton>
          }
        >
          {rows(done)}
        </Section>
      )}

      {dialog?.kind === 'item' && (
        <ShoppingItemDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={list}
          item={dialog.item}
          onSaved={actions.put}
          onDeleted={actions.dropItem}
          onItemGone={(itemId) => actions.itemGone(list.id, itemId)}
          onListGone={() => actions.markGone(list.id)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {(dialog?.kind === 'recipe' || dialog?.kind === 'plan') && (
        <TakeoverDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          source={dialog.kind}
          groups={groups}
          plan={list.groupId ?? 'me'}
          target={{ ready: true, resolve: () => Promise.resolve(list.id) }}
          onList={actions.put}
          onListGone={() => actions.markGone(list.id)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'clear' && (
        <ClearCheckedDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={list}
          ticksSaved={actions.ticksSaved}
          onCleared={actions.put}
          onListGone={() => actions.markGone(list.id)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </div>
  )
}

function ToolbarButton({
  triggerRef,
  icon: Icon,
  offline,
  onClick,
  children,
}: {
  triggerRef: Ref<HTMLButtonElement>
  icon: LucideIcon
  offline: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <TriggerButton
      ref={triggerRef}
      size="sm"
      variant="outline"
      aria-disabled={offline || undefined}
      className="shrink-0 gap-1.5 touch:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      onClick={() => {
        if (!offline) onClick()
      }}
    >
      <Icon aria-hidden className="size-4" />
      {children}
    </TriggerButton>
  )
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <div className="flex items-center justify-between gap-2 pl-3">
        <h2 id={id} className="py-1 text-xs font-semibold text-muted-foreground">
          {title}
        </h2>
        {action}
      </div>
      <ul aria-labelledby={id} className="flex flex-col">
        {children}
      </ul>
    </section>
  )
}
