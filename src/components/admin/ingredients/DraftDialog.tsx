// „Ansehen“ of the change list (#710, spec „Screens und Zustände“): the draft in plain words, grouped like the JSON,
// every point removable. Removing goes through `removeItem`, which takes along what depends on it (an entry's
// synonyms and links).
import { useId, useRef } from 'react'
import { X } from 'lucide-react'
import { Button, cn } from '@postxl/ui-components'
import { removeItem, type CatalogDraftV1, type DraftItem } from '../../../admin/catalogDraft'
import { INGREDIENT_CATEGORY_LABELS } from '../../../catalog/ingredientCategories'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { AdminFormDialog } from '../AdminFormDialog'

type Point = { id: string; item: DraftItem; text: string }

export const DRAFT_HELP =
  'Liste kopieren und im Chat an den Dispatcher geben: ‚Katalog-Änderungsliste umsetzen‘. Ablauf: Backend-Doku 05_Ingredient_Catalog_Data.md.'

export function draftSections(
  draft: CatalogDraftV1,
  texts: readonly { key: string; text: string }[],
): { key: DraftItem['kind']; title: string; points: Point[] }[] {
  const textOf = new Map(texts.map((t) => [t.key, t.text]))
  const shown = (key: string) => `„${textOf.get(key) ?? key}“`
  return [
    {
      key: 'entry',
      title: 'Neue Einträge',
      points: draft.newEntries.map((e) => ({
        id: `entry:${e.name}`,
        item: { kind: 'entry', name: e.name },
        text: [e.plural ? `${e.name} (Plural ${e.plural})` : e.name, INGREDIENT_CATEGORY_LABELS[e.category]].join(
          ' · ',
        ),
      })),
    },
    {
      // A new entry's synonyms count here too, as in the bar.
      key: 'alias',
      title: 'Neue Synonyme',
      points: [
        ...draft.newEntries.flatMap((e) => e.aliases.map((alias) => ({ ingredient: e.name, alias }))),
        ...draft.newAliases,
      ].map(({ ingredient, alias }) => ({
        id: `alias:${ingredient}:${alias}`,
        item: { kind: 'alias', ingredient, alias },
        text: `„${alias}“ → ${ingredient}`,
      })),
    },
    {
      key: 'link',
      title: 'Verknüpfungen',
      points: draft.links.map((l) => ({
        id: `link:${l.key}`,
        item: { kind: 'link', key: l.key },
        text: `${shown(l.key)} → ${l.ingredient}${l.displayName ? ` (als „${l.displayName}“)` : ''}`,
      })),
    },
    {
      key: 'ignored',
      title: 'Ignoriert',
      points: draft.ignored.map((key) => ({ id: `ignored:${key}`, item: { kind: 'ignored', key }, text: shown(key) })),
    },
  ]
}

export function DraftDialog({
  open,
  onClose,
  onCloseAutoFocus,
  draft,
  texts,
  onChange,
}: {
  open: boolean
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
  draft: CatalogDraftV1
  texts: readonly { key: string; text: string }[]
  onChange: (next: CatalogDraftV1) => void
}) {
  const sections = draftSections(draft, texts)
  const points = sections.flatMap((s) => s.points)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const isDesktop = useIsDesktop()

  const remove = (point: Point) => {
    // The focus goes on to the next point (or the one before); the removed one's button is gone.
    const at = points.findIndex((p) => p.id === point.id)
    const next = removeItem(draft, point.item)
    const left = new Set(draftSections(next, texts).flatMap((s) => s.points.map((p) => p.id)))
    const target =
      points.slice(at + 1).find((p) => left.has(p.id)) ?? [...points.slice(0, at)].reverse().find((p) => left.has(p.id))
    onChange(next)
    // Found by attribute: the postxl Button takes no ref. Without a point left, „Schließen“ (the dialog's last button).
    setTimeout(() => {
      const buttons = [...(list.current?.closest('[role=dialog]')?.querySelectorAll('button') ?? [])]
      const el = buttons.find((b) => target && b.dataset.point === target.id) ?? buttons[buttons.length - 1]
      el?.focus()
    })
  }

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Änderungsliste"
      description="Die Punkte der Änderungsliste, jeder lässt sich entfernen."
      submitLabel={null}
      pending={false}
      error={null}
      local
      onSubmit={() => {}}
    >
      {/* The desktop dialog doesn't scroll by itself (the phone sheet does): a long list scrolls here. */}
      <div ref={list} className={cn('flex flex-col gap-4', isDesktop && 'max-h-[60dvh] overflow-y-auto pr-1')}>
        <p className="text-sm text-muted-foreground">{DRAFT_HELP}</p>
        {points.length === 0 && <p className="text-sm">Die Liste ist leer.</p>}
        {sections
          .filter((s) => s.points.length > 0)
          .map((s) => (
            <div key={s.key} className="flex flex-col gap-1">
              <h3 id={`${id}-${s.key}`} className="text-sm font-medium">
                {s.title} ({s.points.length})
              </h3>
              <ul aria-labelledby={`${id}-${s.key}`} className="flex flex-col">
                {s.points.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">{p.text}</span>
                    <Button
                      data-point={p.id}
                      type="button"
                      variant="ghost"
                      size="iconSm"
                      className="shrink-0 touch:size-10"
                      aria-label={`${p.text} entfernen`}
                      onClick={() => remove(p)}
                    >
                      <X aria-hidden className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </div>
    </AdminFormDialog>
  )
}
