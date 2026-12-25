// The ⋯ menu at the end of an admin row (pattern: OwnerMenu in pages/Groups.tsx).
import type { LucideIcon } from 'lucide-react'
import { MoreHorizontal } from 'lucide-react'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

export type AdminMenuItem = {
  label: string
  icon: LucideIcon
  onSelect: () => void
  destructive?: boolean
  // Acts at once, no dialog: the menu gives the focus back to the ⋯ as usual.
  immediate?: boolean
}

export function AdminRowMenu({
  label,
  items,
  disabled,
  disabledHintId,
  triggerRef,
  ariaLabel,
}: {
  // Names the row: „Aktionen für <label>“.
  label: string
  // Replaces that name, e.g. for a row inside a row (a spelling of a group, #709).
  ariaLabel?: string
  items: AdminMenuItem[]
  // Offline: the entries stay visible but can't be chosen.
  disabled: boolean
  disabledHintId?: string
  triggerRef: (el: HTMLButtonElement | null) => void
}) {
  const name = ariaLabel ?? `Aktionen für „${label}“`
  return (
    <ResponsiveMenu
      title={name}
      tooltip="Aktionen"
      trigger={
        <TriggerButton
          ref={triggerRef}
          variant="ghost"
          size="iconSm"
          className="shrink-0 touch:size-10"
          aria-label={name}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </TriggerButton>
      }
      items={items.map(({ immediate, ...item }) => ({
        ...item,
        disabled,
        describedBy: disabled ? disabledHintId : undefined,
        focus: immediate ? undefined : 'self',
      }))}
    />
  )
}
