// One group of „Freitexte“ (#707): the lead spelling with its numbers and the catalog suggestion; a group of several
// spellings opens to show them. A spelling with an amount is never linked automatically, and says so. Done is per
// spelling (#708): a group counts as done once all its spellings are linked or ignored, as partly done while only some
// are (#709: a reload joins split spellings again, the ones already linked stay done).
import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Badge, Button, cn } from '@postxl/ui-components'
import type { IngredientGroup, IngredientGroupMember, IngredientSuggestion } from '../../../admin/ingredientGrouping'
import { ROW_DIVIDER } from '../../rowDivider'
import { countText } from '../format'

export const AMOUNT_HINT = 'Enthält Menge – wird nicht automatisch verknüpft'

const num = (n: number) => n.toLocaleString('de-DE')

// Over several spellings the recipes are a sum, a recipe with two of them counts twice (spec, „Wire-Typen“).
export const recipesText = (group: Pick<IngredientGroup, 'members' | 'recipesUpTo'>) =>
  group.members.length > 1 ? `bis zu ${num(group.recipesUpTo)}` : num(group.recipesUpTo)

export const unitText = (unit: string | null) => unit ?? 'ohne'

export function SuggestionChip({ suggestion }: { suggestion: IngredientSuggestion }) {
  if (suggestion.kind === 'new')
    return (
      <Badge variant="outline" className="font-normal">
        Neuer Eintrag
      </Badge>
    )
  return (
    <Badge
      variant={suggestion.certain ? 'secondary' : 'outline'}
      className={cn('font-normal', !suggestion.certain && 'text-muted-foreground')}
    >
      <span className="sr-only">{suggestion.certain ? 'Vorschlag: ' : 'Unsicherer Vorschlag: '}</span>
      <span aria-hidden>→ </span>
      {suggestion.name}
      {!suggestion.certain && '?'}
    </Badge>
  )
}

function ExpandButton({
  open,
  onToggle,
  controls,
  label,
}: {
  open: boolean
  onToggle: () => void
  controls: string | undefined
  label: string
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 shrink-0 touch:size-10"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
    >
      <ChevronRight aria-hidden className={cn('size-4 transition-transform', open && 'rotate-90')} />
    </Button>
  )
}

const Hint = () => <span className="block text-xs text-muted-foreground">{AMOUNT_HINT}</span>

// Per key: linked (in the change list), ignored, or open.
export type Done = 'linked' | 'ignored' | null

// Partly done is still open: it stays in the list with „Erledigte ausblenden“.
export type GroupDone = Done | 'partial'

export function groupDone(group: IngredientGroup, doneOf: (key: string) => Done): GroupDone {
  const states = group.members.map((m) => doneOf(m.key))
  if (states.every((d) => d === null)) return null
  if (states.some((d) => d === null)) return 'partial'
  return states.every((d) => d === 'ignored') ? 'ignored' : 'linked'
}

const DONE_LABEL: Record<NonNullable<GroupDone>, string> = {
  linked: 'in Liste',
  ignored: 'ignoriert',
  partial: 'teilweise',
}

function DoneBadge({ done, className }: { done: GroupDone; className?: string }) {
  if (done === null) return null
  return (
    <Badge variant="secondary" className={cn('font-normal', className)}>
      {DONE_LABEL[done]}
    </Badge>
  )
}

type RowProps = {
  group: IngredientGroup
  doneOf: (key: string) => Done
  actions: ReactNode
  // the ⋯ of one spelling in the opened group (Auftrennen, Verschieben, #709)
  memberActions?: (member: IngredientGroupMember) => ReactNode
}

export function TextGroupTableRow({ group, doneOf, actions, memberActions }: RowProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const several = group.members.length > 1
  const done = groupDone(group, doneOf)
  // Done rows step back; the menu stays as it was, a group can be linked anew.
  const dim = done !== null && done !== 'partial' && 'opacity-60'
  return (
    <>
      <tr className="border-t border-divider">
        <td className="px-2 py-1.5">
          <div className="flex items-center gap-1">
            {several ? (
              <ExpandButton
                open={open}
                onToggle={() => setOpen((o) => !o)}
                controls={open ? id : undefined}
                label={`Schreibweisen von „${group.lead.text}“`}
              />
            ) : (
              <span aria-hidden className="size-7 shrink-0" />
            )}
            <div className={cn('min-w-0', dim)}>
              <span className="font-medium">{group.lead.text}</span>
              {several && (
                <span className="block text-xs text-muted-foreground">{group.members.length} Schreibweisen</span>
              )}
              {!several && group.lead.hasAmount && <Hint />}
            </div>
          </div>
        </td>
        <td className={cn('px-2 py-1.5 text-right tabular-nums', dim)}>{num(group.lines)}</td>
        <td className={cn('px-2 py-1.5 text-right tabular-nums', dim)}>{recipesText(group)}</td>
        <td className={cn('px-2 py-1.5 text-muted-foreground', dim)}>{unitText(group.topUnit)}</td>
        <td className="px-2 py-1.5">
          <span className="flex flex-wrap items-center gap-1">
            <span className={cn(dim)}>
              <SuggestionChip suggestion={group.suggestion} />
            </span>
            <DoneBadge done={done} />
          </span>
        </td>
        <td className="py-1.5 pr-1 text-right">{actions}</td>
      </tr>
      {several && open && (
        <tr id={id}>
          <td colSpan={6} className="px-2 pb-2">
            <MemberList members={group.members} doneOf={doneOf} actions={memberActions} className="ml-8" />
          </td>
        </tr>
      )}
    </>
  )
}

export function TextGroupListItem({ group, doneOf, actions, memberActions }: RowProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const several = group.members.length > 1
  const done = groupDone(group, doneOf)
  return (
    <li className={cn(ROW_DIVIDER, 'flex flex-col gap-1 px-3 py-2.5')}>
      <div className="flex items-start gap-1">
        <div
          className={cn('flex min-w-0 flex-1 flex-col gap-0.5', done !== null && done !== 'partial' && 'opacity-60')}
        >
          <span className="font-medium">{group.lead.text}</span>
          <span className="text-sm text-muted-foreground">
            {countText(group.lines, 'Zeile', 'Zeilen')} · {recipesText(group)}{' '}
            {group.recipesUpTo === 1 ? 'Rezept' : 'Rezepte'} · Einheit: {unitText(group.topUnit)}
          </span>
          {!several && group.lead.hasAmount && <Hint />}
          <span className="flex flex-wrap items-center gap-1">
            <SuggestionChip suggestion={group.suggestion} />
          </span>
        </div>
        {done !== null && (
          <span className="pt-0.5">
            <DoneBadge done={done} />
          </span>
        )}
        {several && (
          <ExpandButton
            open={open}
            onToggle={() => setOpen((o) => !o)}
            controls={open ? id : undefined}
            label={`${group.members.length} Schreibweisen von „${group.lead.text}“`}
          />
        )}
        {actions}
      </div>
      {several && open && (
        <div id={id}>
          <MemberList members={group.members} doneOf={doneOf} actions={memberActions} />
        </div>
      )}
    </li>
  )
}

function MemberList({
  members,
  doneOf,
  actions,
  className,
}: {
  members: readonly IngredientGroupMember[]
  doneOf: (key: string) => Done
  actions?: (member: IngredientGroupMember) => ReactNode
  className?: string
}) {
  return (
    <ul aria-label="Schreibweisen" className={cn('flex flex-col gap-1 border-l border-divider pl-3', className)}>
      {members.map((m) => (
        <li key={m.key} className="flex items-start gap-1 text-sm">
          <div className="min-w-0 flex-1">
            <span>{m.text}</span>
            <span className="text-muted-foreground">
              {' '}
              · {countText(m.lines, 'Zeile', 'Zeilen')} · {countText(m.recipes, 'Rezept', 'Rezepte')}
            </span>
            <DoneBadge done={doneOf(m.key)} className="ml-1.5" />
            {m.hasAmount && <Hint />}
          </div>
          {actions?.(m)}
        </li>
      ))}
    </ul>
  )
}
