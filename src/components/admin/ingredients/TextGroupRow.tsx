// One group of „Freitexte“ (#707): the lead spelling with its numbers and the catalog suggestion; a group of several
// spellings opens to show them. A spelling with an amount is never linked automatically, and says so.
import { useId, useState } from 'react'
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

export function TextGroupTableRow({ group }: { group: IngredientGroup }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const several = group.members.length > 1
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
            <div className="min-w-0">
              <span className="font-medium">{group.lead.text}</span>
              {several && (
                <span className="block text-xs text-muted-foreground">{group.members.length} Schreibweisen</span>
              )}
              {!several && group.lead.hasAmount && <Hint />}
            </div>
          </div>
        </td>
        <td className="px-2 py-1.5 text-right tabular-nums">{num(group.lines)}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{recipesText(group)}</td>
        <td className="px-2 py-1.5 text-muted-foreground">{unitText(group.topUnit)}</td>
        <td className="px-2 py-1.5">
          <SuggestionChip suggestion={group.suggestion} />
        </td>
      </tr>
      {several && open && (
        <tr id={id}>
          <td colSpan={5} className="px-2 pb-2">
            <MemberList members={group.members} className="ml-8" />
          </td>
        </tr>
      )}
    </>
  )
}

export function TextGroupListItem({ group }: { group: IngredientGroup }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const several = group.members.length > 1
  return (
    <li className={cn(ROW_DIVIDER, 'flex flex-col gap-1 px-3 py-2.5')}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium">{group.lead.text}</span>
          <span className="text-sm text-muted-foreground">
            {countText(group.lines, 'Zeile', 'Zeilen')} · {recipesText(group)}{' '}
            {group.recipesUpTo === 1 ? 'Rezept' : 'Rezepte'} · Einheit: {unitText(group.topUnit)}
          </span>
          {!several && group.lead.hasAmount && <Hint />}
          <span>
            <SuggestionChip suggestion={group.suggestion} />
          </span>
        </div>
        {several && (
          <ExpandButton
            open={open}
            onToggle={() => setOpen((o) => !o)}
            controls={open ? id : undefined}
            label={`${group.members.length} Schreibweisen von „${group.lead.text}“`}
          />
        )}
      </div>
      {several && open && (
        <div id={id}>
          <MemberList members={group.members} />
        </div>
      )}
    </li>
  )
}

function MemberList({ members, className }: { members: readonly IngredientGroupMember[]; className?: string }) {
  return (
    <ul aria-label="Schreibweisen" className={cn('flex flex-col gap-1 border-l border-divider pl-3', className)}>
      {members.map((m) => (
        <li key={m.key} className="text-sm">
          <span>{m.text}</span>
          <span className="text-muted-foreground">
            {' '}
            · {countText(m.lines, 'Zeile', 'Zeilen')} · {countText(m.recipes, 'Rezept', 'Rezepte')}
          </span>
          {m.hasAmount && <Hint />}
        </li>
      ))}
    </ul>
  )
}
