// The ⋯ menu of a free-text group (#708): Übernehmen, Zuordnen zu …, Neuer Eintrag, Ignorieren (and Verschieben,
// #709). A sure suggestion is taken straight away; an unsure one and „Zuordnen“ ask about the synonym first, a „Neu“
// suggestion opens the entry dialog. Everything lands in the local draft, nothing goes to the server.
import { Check, EyeOff, Link2, MoveRight, Plus } from 'lucide-react'
import type { IngredientGroup } from '../../../admin/ingredientGrouping'
import { AdminRowMenu, type AdminMenuItem } from '../AdminRowMenu'

export type GroupAction =
  | { kind: 'take'; ingredientName: string }
  | { kind: 'assign'; initialName: string | null; saveAliasDefault: boolean }
  | { kind: 'new' }
  | { kind: 'ignore' }
  | { kind: 'move' }

// What „Übernehmen“ does for this group's suggestion.
export function takeAction(group: IngredientGroup): GroupAction {
  const s = group.suggestion
  if (s.kind === 'new') return { kind: 'new' }
  return s.certain
    ? { kind: 'take', ingredientName: s.name }
    : { kind: 'assign', initialName: s.name, saveAliasDefault: false }
}

export function GroupActions({
  group,
  onAction,
  triggerRef,
}: {
  group: IngredientGroup
  onAction: (action: GroupAction) => void
  triggerRef: (el: HTMLButtonElement | null) => void
}) {
  const take = takeAction(group)
  const items: AdminMenuItem[] = [
    { label: 'Übernehmen', icon: Check, onSelect: () => onAction(take), immediate: take.kind === 'take' },
    {
      label: 'Zuordnen zu …',
      icon: Link2,
      onSelect: () => onAction({ kind: 'assign', initialName: null, saveAliasDefault: true }),
    },
    { label: 'Neuer Eintrag', icon: Plus, onSelect: () => onAction({ kind: 'new' }) },
    { label: 'Ignorieren', icon: EyeOff, onSelect: () => onAction({ kind: 'ignore' }), immediate: true },
    // A group of one spelling doesn't open, so its spelling's „Verschieben“ (#709) sits here.
    ...(group.members.length === 1
      ? [{ label: 'Verschieben …', icon: MoveRight, onSelect: () => onAction({ kind: 'move' }) }]
      : []),
  ]
  return <AdminRowMenu label={group.lead.text} items={items} disabled={false} triggerRef={triggerRef} />
}
