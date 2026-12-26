// „Meine Kategorien“: the user's categories, created, renamed, recoloured, reordered and deleted here. Those of others
// shared with them stand in between (#878): they can be reordered and left.
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Alert, AlertTitle, Card, cn } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import {
  ArrowDown,
  ArrowUp,
  Folder,
  GripVertical,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react'
import { useCategories } from '../catalog/CatalogProvider'
import { useCategoryActions } from '../catalog/useCategoryActions'
import { CategoryEditorCard } from '../components/category/CategoryEditorCard'
import { CategoryMark } from '../components/category/CategoryMark'
import { DeleteCategoryDialog } from '../components/category/DeleteCategoryDialog'
import { LeaveCategoryDialog } from '../components/category/LeaveCategoryDialog'
import { ShareCategoryDialog } from '../components/category/ShareCategoryDialog'
import { ForeignStanding } from '../components/category/CategoryStanding'
import { isOwnCategory } from '../api/views'
import { EmptyState, ErrorState } from '../components/StateCard'
import { ResponsiveMenu } from '../components/ResponsiveMenu'
import { TriggerButton } from '../components/TriggerButton'
import { FOCUS_RING } from '../components/focusRing'
import { CATEGORY_ROW, CategoryRowsSkeleton } from '../components/category/CategoryRowsSkeleton'
import { Page } from '../components/shell/Page'
import { categoryPageHref } from '../components/shell/nav'
import { useFlip } from '../hooks/useFlip'
import { useGripReorder } from '../hooks/useGripReorder'
import { useOffline } from '../hooks/useOffline'
import { moveCategory } from '../lib/moveCategory'
import type { UserCategory, UserCategoryId } from '../api/protocol'
import { userErrorText } from '../lib/errorMessage'

// `target` outlives `open`, so a closing dialog keeps its title and name during the exit animation. `key` is new per
// opening: the dialog (and the inline editor) starts from scratch every time, even when reopened mid-animation.
type DialogState = { kind: 'delete' | 'leave' | 'share'; target: UserCategory; open: boolean; key: number }
// The mockup edits inline: one card under the list, null target = a new category.
type EditorState = { target: UserCategory | null; key: number }

const recipeCount = (n: number) => `${n} ${n === 1 ? 'Rezept' : 'Rezepte'}`

export function Categories() {
  const categories = useCategories()
  const ordered = [...categories.list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  // While the editor saves, nothing may replace it: a failed save would report into a card that is gone.
  const [editorSaving, setEditorSaving] = useState(false)
  // The opening the page shows now. A card dropped mid-save (its category deleted in another tab) still finishes its
  // request and calls onClose; that must not close a newer card.
  const currentEditorKey = useRef<number | null>(null)
  // Set when the editor closes; run once it is gone, so focus lands on a trigger that exists by then.
  const focusAfterEditor = useRef<(() => void) | null>(null)
  const openings = useRef(0)
  // Header and empty state never show at once: one ref for whichever „Neue Kategorie“ is rendered.
  const newButton = useRef<HTMLButtonElement>(null)
  const menuTriggers = useRef(new Map<UserCategoryId, HTMLButtonElement>())
  const { reorder } = useCategoryActions()
  const [moveFailed, setMoveFailed] = useState(false)
  // The new position after a move, for screen readers (#381). The nonce re-announces an identical text.
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number }>({ text: '', nonce: 0 })
  const moves = useRef(0)
  const lastMoved = useRef<UserCategoryId | null>(null)

  const focusLastMoved = () => {
    const trigger = lastMoved.current === null ? undefined : menuTriggers.current.get(lastMoved.current)
    ;(trigger ?? newButton.current)?.focus()
  }

  // Each move (menu or drag) sends the whole current list; only the latest one decides (the catalog rolls back only
  // for that one).
  const orderedIds = ordered.map((c) => c.id)
  const commitOrder = (ids: UserCategoryId[], moved: UserCategoryId) => {
    // The list can change while the menu is open (e.g. another tab): a move that changes nothing sends nothing.
    if (ids.every((id, k) => id === orderedIds[k])) return
    const mine = ++moves.current
    lastMoved.current = moved
    setMoveFailed(false)
    const name = ordered.find((c) => c.id === moved)?.name ?? ''
    setAnnouncement((m) => ({
      text: `${name} ist jetzt an Position ${ids.indexOf(moved) + 1} von ${ids.length}`,
      nonce: m.nonce + 1,
    }))
    // A rollback moves the row back; React DOM re-focuses its ⋯ after the commit if the move blurred it. The
    // „Reihenfolge nicht gespeichert“ alert speaks for itself, so the stale position goes.
    void reorder(ids).catch(() => {
      if (mine !== moves.current) return
      setMoveFailed(true)
      setAnnouncement((m) => ({ text: '', nonce: m.nonce + 1 }))
    })
  }
  const move = (category: UserCategory, delta: -1 | 1) =>
    commitOrder(moveCategory(orderedIds, category.id, delta), category.id)
  const drag = useGripReorder(orderedIds, commitOrder)
  const position = new Map(orderedIds.map((id, k) => [id, k]))
  const listRef = useRef<HTMLUListElement>(null)
  useFlip(listRef, orderedIds, drag.dropping)
  // Create, edit, sort and delete need the server (docs/architecture.md §1); assigning recipes still works offline.
  const offline = useOffline()
  const offlineHintId = useId()
  // A drag already under way keeps its grip; its drop then fails like any move offline.
  const canDrag = ordered.length > 1 && (!offline || drag.draggingId !== null)

  // Opening another one replaces an open editor and drops its draft.
  const openEditor = (target: UserCategory | null) => {
    currentEditorKey.current = ++openings.current
    setEditor({ target, key: currentEditorKey.current })
  }
  const openDialog = (kind: DialogState['kind'], target: UserCategory) => {
    setDialog({ kind, target, open: true, key: ++openings.current })
  }
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))

  // Back to the row's ⋯, or, when there is no such row (created, deleted), to „Neue Kategorie“.
  const focusTrigger = (target: UserCategory | null) => {
    const trigger = target ? menuTriggers.current.get(target.id) : undefined
    ;(trigger ?? newButton.current)?.focus()
  }
  // The ⋯ item that opened the dialog is gone by now.
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    focusTrigger(dialog?.target ?? null)
  }
  const closeEditor = (opening: EditorState) => {
    if (opening.key !== currentEditorKey.current) return
    currentEditorKey.current = null
    focusAfterEditor.current = () => focusTrigger(opening.target)
    // In the same render as the close, so „Neue Kategorie“ is enabled again before focus goes back to it.
    setEditorSaving(false)
    setEditor(null)
  }

  useEffect(() => {
    if (editor) return
    focusAfterEditor.current?.()
    focusAfterEditor.current = null
  }, [editor])

  // The category being edited was deleted (here or in another tab): its draft has nothing left to save to.
  const editedGone = editor?.target != null && !categories.list.some((c) => c.id === editor.target?.id)
  useEffect(() => {
    if (!editedGone) return
    currentEditorKey.current = null
    focusAfterEditor.current = () => focusTrigger(null)
    setEditorSaving(false)
    setEditor(null)
  }, [editedGone])

  const newCategoryButton = (
    // aria-disabled offline, not disabled: focus falls back to this button when the editor closes or a row goes.
    <TriggerButton
      ref={newButton}
      variant="outline"
      size="sm"
      className="touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      disabled={editorSaving}
      aria-disabled={offline || undefined}
      aria-describedby={offline ? offlineHintId : undefined}
      onClick={() => {
        if (!offline) openEditor(null)
      }}
    >
      <Plus aria-hidden className="size-4" />
      Neue Kategorie
    </TriggerButton>
  )

  const ready = categories.status === 'ready'

  return (
    // Back and title sit in the shell header (/categories is a subpage); the content is the mockup's `.narrow`.
    <Page className="pb-10">
      <h1 className="sr-only">Kategorien</h1>

      <section aria-labelledby="my-categories" className="flex max-w-[640px] flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="my-categories" className="text-lg font-semibold tracking-[-0.01em]">
            Meine Kategorien
          </h2>
          {ready && ordered.length > 0 && newCategoryButton}
        </div>
        <p className="-mt-1 text-sm text-muted-foreground">
          Kategorien sind Sammlungen, ein Rezept kann in mehreren sein. Andere sehen nur, was du mit ihnen teilst. Die
          Reihenfolge gilt nur für dich.
        </p>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            {ordered.every(isOwnCategory)
              ? 'Kategorien anlegen, bearbeiten, teilen, sortieren und löschen ist offline nicht möglich.'
              : 'Kategorien anlegen, bearbeiten, teilen, sortieren, löschen und verlassen ist offline nicht möglich.'}
          </p>
        )}

        {categories.status === 'loading' && <CategoryRowsSkeleton rowTestId="category-row-skeleton" />}

        {categories.status === 'error' && (
          <ErrorState
            title="Kategorien konnten nicht geladen werden"
            description={userErrorText(categories.error)}
            onRetry={categories.retry}
          />
        )}

        {ready && ordered.length === 0 && (
          <EmptyState
            icon={Folder}
            title="Noch keine Kategorien"
            description="Leg eine an und sammle darin Rezepte."
            action={newCategoryButton}
          />
        )}

        {ready && moveFailed && (
          <Alert variant="destructive" className="flex items-center justify-between gap-2">
            <AlertTitle className="mb-0">Reihenfolge nicht gespeichert</AlertTitle>
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="icon"
                  aria-label="Schließen"
                  className="touch:size-10"
                  onClick={() => {
                    setMoveFailed(false)
                    focusLastMoved()
                  }}
                >
                  <X aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Schließen</TooltipContent>
            </Tooltip>
          </Alert>
        )}

        {ready && ordered.length > 0 && (
          <Card className="gap-0 p-1">
            {/* relative: the rows' offsetTop, which the slide animation measures, counts from the list. */}
            <ul
              ref={listRef}
              aria-label="Meine Kategorien"
              className={cn('relative', drag.draggingId !== null && 'select-none [&_*]:cursor-grabbing')}
            >
              {ordered.map((c) => (
                <li
                  key={c.id}
                  data-flip-key={c.id}
                  className={cn(
                    CATEGORY_ROW,
                    drag.draggingId === null && 'hover:bg-hover',
                    drag.rowClass(c.id),
                    drag.draggingId === c.id && 'relative z-10 bg-card shadow-lg',
                  )}
                >
                  {canDrag && (
                    // Pointer only, so not a button: keyboard sorting stays with „Nach oben/Nach unten“ in the ⋯ menu.
                    <div
                      aria-hidden
                      data-testid="category-grip"
                      className="flex shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground select-none [-webkit-touch-callout:none] touch:size-10 touch:-mx-3"
                      {...drag.gripProps(c.id)}
                    >
                      <GripVertical className="size-4" />
                    </div>
                  )}
                  <CategoryMark category={c} size="md" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    {/* Touch: the padding grows the tap area to 40 px inside truncate's clip, the negative margins
                        keep the row height; relative keeps the link above the count for hit-testing, so on touch a
                        tap on the count opens the category too. */}
                    <Link
                      to={categoryPageHref(c.id)}
                      className={cn('relative truncate rounded-sm font-medium touch:-my-2.5 touch:py-2.5', FOCUS_RING)}
                    >
                      {c.name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {recipeCount(c.recipes.length)}
                      {!isOwnCategory(c) && (
                        <>
                          {' · '}
                          <ForeignStanding category={c} />
                        </>
                      )}
                    </span>
                  </div>
                  <ResponsiveMenu
                    title={c.name}
                    tooltip="Aktionen"
                    trigger={
                      <TriggerButton
                        ref={(el) => {
                          if (el) menuTriggers.current.set(c.id, el)
                          else menuTriggers.current.delete(c.id)
                        }}
                        variant="ghost"
                        size="iconSm"
                        className="touch:size-10"
                        aria-label={`Aktionen für „${c.name}“`}
                      >
                        <MoreHorizontal aria-hidden className="size-4" />
                      </TriggerButton>
                    }
                    items={[
                      // Editor and dialog place the focus themselves, a move leaves it on this ⋯.
                      ...(isOwnCategory(c)
                        ? [
                            {
                              label: 'Bearbeiten',
                              icon: Pencil,
                              disabled: editorSaving || offline,
                              onSelect: () => openEditor(c),
                              focus: 'self' as const,
                            },
                            {
                              label: 'Teilen',
                              icon: Share2,
                              disabled: editorSaving || offline,
                              onSelect: () => openDialog('share', c),
                              focus: 'self' as const,
                            },
                          ]
                        : []),
                      ...(position.get(c.id)! > 0
                        ? [{ label: 'Nach oben', icon: ArrowUp, disabled: offline, onSelect: () => move(c, -1) }]
                        : []),
                      ...(position.get(c.id)! < ordered.length - 1
                        ? [{ label: 'Nach unten', icon: ArrowDown, disabled: offline, onSelect: () => move(c, 1) }]
                        : []),
                      {
                        ...(isOwnCategory(c)
                          ? { label: 'Löschen', icon: Trash2, onSelect: () => openDialog('delete', c) }
                          : { label: 'Kategorie verlassen', icon: LogOut, onSelect: () => openDialog('leave', c) }),
                        destructive: true,
                        disabled: editorSaving || offline,
                        focus: 'self',
                      },
                    ]}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {ready && editor && !editedGone && (
          <CategoryEditorCard
            key={editor.key}
            category={editor.target}
            onClose={() => closeEditor(editor)}
            onSavingChange={setEditorSaving}
          />
        )}

        <p role="status" aria-live="polite" className="sr-only">
          <span key={announcement.nonce}>{announcement.text}</span>
        </p>
      </section>

      {dialog?.kind === 'leave' && (
        <LeaveCategoryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          category={dialog.target}
          onLeft={closeDialog}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'share' && (
        <ShareCategoryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          category={dialog.target}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteCategoryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          category={dialog.target}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </Page>
  )
}
