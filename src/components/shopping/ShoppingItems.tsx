// The items of the open list (#824): the open ones by supermarket area or by recipe (#887), the ticked ones below under
// „Erledigt“, with the dialogs to add, edit and clear them. The page keys it by list, so its dialogs go with the list.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { cn } from '@postxl/ui-components'
import { BookOpen, MoreHorizontal, ShoppingCart, Trash2 } from 'lucide-react'
import type { Group, RecipeId, ShoppingItem, ShoppingItemId, ShoppingList } from '../../api/protocol'
import { useTags } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSpeechEngine } from '../../hooks/useSpeechEngine'
import { plainTagText } from '../../lib/tagTokens'
import { hasRecipeItems, recipeCount, recipeSections, sectionItems, type ShareRow } from '../../shopping/items'
import { rememberGrouping, storedGrouping, type Grouping } from '../../shopping/lists'
import type { useShoppingList } from '../../shopping/useShoppingList'
import { Segment } from '../list/Segment'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { EmptyState } from '../StateCard'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { AddItemsMenu } from './AddItemsMenu'
import { ClearCheckedDialog } from './ClearCheckedDialog'
import { RemoveRecipeDialog } from './RemoveRecipeDialog'
import { ShoppingItemDialog } from './ShoppingItemDialog'
import { ShoppingItemRow } from './ShoppingItemRow'
import { TakeoverDialog } from './TakeoverDialog'

// `item` outlives `open` for the exit animation; `key` is new per opening.
type DialogState = {
  kind: 'item' | 'voice' | 'clear' | 'recipe' | 'plan' | 'remove'
  item: ShoppingItem | null
  /** The section whose row opened it. */
  section: string
  /** Of 'remove': the recipe, and the sections to go on to once its own is gone. */
  recipe?: { id: RecipeId; name: string; next: string[] }
  open: boolean
  key: number
}
// `share`: only in the view by recipes, where an item can stand in several sections.
type ViewSection = {
  key: string
  title: ReactNode
  recipe?: { id: RecipeId; name: string }
  rows: { item: ShoppingItem; share?: ShareRow }[]
}
// Where a row is, so the focus finds it again.
type Place = { section: string; selector: string }

const DONE = 'done'

// postxl's Checkbox may put the attribute on its input or around it.
const itemBox = (id: ShoppingItemId | string) => `:is(input[data-item="${id}"], [data-item="${id}"] input)`
const editButton = (id: ShoppingItemId | string) => `[data-edit-item="${id}"]`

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
    'put' | 'markGone' | 'dropItem' | 'itemGone' | 'recipeGone' | 'setChecked' | 'ticksSaved'
  >
  /** A dialog closed because the whole list is gone, and this component with it. */
  onFocusLost: () => void
}) {
  const { byId: tags } = useTags()
  const { open, done } = sectionItems(list)
  const recipes = recipeCount(list.items)
  const [grouping, setGrouping] = useState(storedGrouping)
  const canGroup = hasRecipeItems(list.items)
  const byRecipe = canGroup && grouping === 'recipes'
  const sections: ViewSection[] = byRecipe
    ? recipeSections(list).map((s) => ({
        key: s.key,
        title: s.recipeId === null ? s.label : <TagText value={s.label} />,
        recipe: s.recipeId === null ? undefined : { id: s.recipeId, name: plainTagText(s.label, tags) },
        rows: s.rows.map((share) => ({ item: share.item, share })),
      }))
    : open.map((s) => ({ key: s.category, title: s.label, rows: s.items.map((item) => ({ item })) }))
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()

  const root = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const voiceButton = useRef<HTMLButtonElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const firstButton = useRef<HTMLButtonElement>(null)
  const speech = useSpeechEngine()
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const openings = useRef(0)
  const openDialog = (kind: DialogState['kind'], item: ShoppingItem | null, section = '') =>
    setDialog({ kind, item, section, open: true, key: ++openings.current })
  // In its own section first, then wherever the item has gone.
  const find = ({ section, selector }: Place) =>
    root.current?.querySelector<HTMLElement>(`[data-section="${section}"] ${selector}`) ??
    root.current?.querySelector<HTMLElement>(selector)
  const openRemove = (recipe: { id: RecipeId; name: string }, section: string) => {
    const keys = sections.map((s) => s.key)
    const at = keys.indexOf(section)
    const next = [...keys.slice(at + 1), ...keys.slice(0, at).reverse()]
    setDialog({ kind: 'remove', item: null, section, recipe: { ...recipe, next }, open: true, key: ++openings.current })
  }
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    if (dialog?.recipe) {
      // Without open recipe items left the sections are the areas again: the first one, or else „Erledigt“.
      const target =
        [dialog.section, ...dialog.recipe.next]
          .map((key) => root.current?.querySelector<HTMLElement>(`[data-section="${key}"] :is([data-menu], input)`))
          .find(Boolean) ??
        root.current?.querySelector<HTMLElement>('[data-section] input') ??
        firstButton.current ??
        addButton.current
      if (target) target.focus()
      else onFocusLost()
      return
    }
    const edited = dialog?.item && find({ section: dialog.section, selector: editButton(dialog.item.id) })
    const target =
      edited ||
      (dialog?.kind === 'clear' && clearButton.current) ||
      (dialog?.kind === 'voice' && voiceButton.current) ||
      addButton.current
    if (target) target.focus()
    else onFocusLost()
  }

  // A ticked row moves to another section, which drops its focus; the keyboard goes on with the row after it.
  // Someone else's tick moves or removes a focused row too: focus follows it, or goes to the plus.
  const nextFocus = useRef<Place | null>(null)
  const focused = useRef<Place | null>(null)
  useLayoutEffect(() => {
    if (nextFocus.current === null) {
      if (focused.current === null || document.activeElement !== document.body) return
      ;(find(focused.current) ?? addButton.current)?.focus({ preventScroll: true })
      return
    }
    find(nextFocus.current)?.focus()
    nextFocus.current = null
  })
  const toggle = (item: ShoppingItem, section: string) => {
    const order = [
      ...sections.flatMap((s) => s.rows.map((r) => ({ section: s.key, id: r.item.id }))),
      ...done.map((i) => ({ section: DONE, id: i.id })),
    ]
    const at = order.findIndex((r) => r.section === section && r.id === item.id)
    // The item's rows in other sections go with it.
    const stays = (r: { id: ShoppingItemId }) => r.id !== item.id
    const near = [...order.slice(at + 1).filter(stays), ...order.slice(0, at).reverse().filter(stays)]
    const next = (byRecipe && near.find((r) => r.section === section)) || near[0] || { section, id: item.id }
    nextFocus.current = { section: next.section, selector: itemBox(next.id) }
    actions.setChecked(list.id, item, !item.checked)
  }
  const renderRows = (section: string, rows: ViewSection['rows']) =>
    rows.map(({ item, share }) => (
      <ShoppingItemRow
        key={item.id}
        item={item}
        share={share}
        shared={list.groupId !== null}
        offline={offline}
        canTick={canTick}
        tickHintId={tickHintId}
        onToggle={() => toggle(item, section)}
        onEdit={() => openDialog('item', item, section)}
      />
    ))

  const addMenu = (
    <AddItemsMenu
      ref={addButton}
      offline={offline}
      offlineHintId={tickHintId}
      onAdd={(what) => openDialog(what, null)}
      onVoice={speech ? () => openDialog('voice', null) : undefined}
      voiceRef={voiceButton}
    />
  )

  return (
    <div
      ref={root}
      // The page's bottom padding clears one round button (#74), this the microphone above it.
      className={cn('flex flex-col gap-5', speech && 'phone:pb-16')}
      onFocus={(e) => {
        const { item, editItem } = (e.target.closest<HTMLElement>('[data-item], [data-edit-item]') ?? e.target).dataset
        // Any other element (the clear button) has no new place to follow to.
        focused.current = {
          section: e.target.closest<HTMLElement>('[data-section]')?.dataset.section ?? '',
          selector: item ? itemBox(item) : editItem ? editButton(editItem) : '[data-item=""]',
        }
      }}
      // Not called for an element React removes: exactly then the focus is to be placed anew.
      onBlur={() => {
        focused.current = null
      }}
    >
      {(isDesktop || recipes > 0) && (
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2 phone:min-h-0">
          <p className="text-sm text-muted-foreground tabular-nums">
            {recipes > 0 && `Erstellt aus ${recipes} ${recipes === 1 ? 'Rezept' : 'Rezepten'}`}
          </p>
          {isDesktop && addMenu}
        </div>
      )}
      {!isDesktop && addMenu}

      {list.items.length === 0 && (
        <EmptyState
          icon={ShoppingCart}
          title="Noch keine Artikel"
          description="Was hier steht, kannst du beim Einkaufen abhaken."
          action={
            <TriggerButton ref={firstButton} size="sm" disabled={offline} onClick={() => openDialog('item', null)}>
              Artikel hinzufügen
            </TriggerButton>
          }
        />
      )}
      {canGroup && (
        <div className="flex">
          <Segment<Grouping>
            aria-label="Gruppieren nach"
            value={grouping}
            onChange={(next) => {
              setGrouping(next)
              rememberGrouping(next)
            }}
            withLabels
            full={!isDesktop}
            itemClassName="h-8 touch:h-10"
            options={[
              { value: 'categories', label: 'Kategorien' },
              { value: 'recipes', label: 'Rezepte' },
            ]}
          />
        </div>
      )}
      {sections.map((s) => (
        <Section
          key={s.key}
          name={s.key}
          title={s.title}
          action={
            s.recipe && (
              <RecipeMenu
                name={s.recipe.name}
                offline={offline}
                offlineHintId={tickHintId}
                onView={() => void navigate(`/recipes/${s.recipe!.id}`)}
                onRemove={() => openRemove(s.recipe!, s.key)}
              />
            )
          }
        >
          {renderRows(s.key, s.rows)}
        </Section>
      ))}
      {done.length > 0 && open.length === 0 && <p className="text-sm">Alles erledigt.</p>}
      {done.length > 0 && (
        <Section
          name={DONE}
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
          {renderRows(
            DONE,
            done.map((item) => ({ item })),
          )}
        </Section>
      )}

      {(dialog?.kind === 'item' || dialog?.kind === 'voice') && (
        <ShoppingItemDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={list}
          item={dialog.item}
          speech={speech}
          voice={dialog.kind === 'voice'}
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
      {dialog?.recipe && (
        <RemoveRecipeDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={list}
          recipe={dialog.recipe}
          ticksSaved={actions.ticksSaved}
          onRemoved={actions.put}
          onRecipeGone={() => actions.recipeGone(list.id)}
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

function RecipeMenu({
  name,
  offline,
  offlineHintId,
  onView,
  onRemove,
}: {
  name: string
  offline: boolean
  offlineHintId: string | undefined
  onView: () => void
  onRemove: () => void
}) {
  return (
    <ResponsiveMenu
      title={name}
      tooltip="Aktionen"
      trigger={
        <TriggerButton
          variant="ghost"
          size="iconSm"
          data-menu
          className="shrink-0 text-muted-foreground touch:size-11"
          aria-label={`Aktionen für „${name}“`}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </TriggerButton>
      }
      items={[
        { label: 'Rezept ansehen', icon: BookOpen, onSelect: onView, focus: 'self' },
        {
          label: 'Von der Liste entfernen',
          icon: Trash2,
          destructive: true,
          blocked: offline,
          describedBy: offline ? offlineHintId : undefined,
          onSelect: onRemove,
          focus: 'self',
        },
      ]}
    />
  )
}

function Section({
  name,
  title,
  action,
  children,
}: {
  name: string
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-section={name}>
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
