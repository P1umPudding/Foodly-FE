// The ⋯ menu at the end of an admin row (pattern: OwnerMenu in pages/Groups.tsx). Its entries are described once, so
// the switch to a sheet on the phone (#597) only touches this file.
import { useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { MoreHorizontal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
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
  // Set when an entry opens a dialog: that places focus itself, so the menu must not put it back on the ⋯ first.
  const handsOff = useRef(false)
  return (
    // Not modal: a modal menu opening a modal dialog can leave pointer-events: none on the body.
    <DropdownMenu modal={false}>
      <Tooltip>
        {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs. */}
        <DropdownMenuTrigger asChild>
          <TooltipTrigger asChild>
            <TriggerButton
              ref={triggerRef}
              variant="ghost"
              size="iconSm"
              className="shrink-0 touch:size-10"
              aria-label={ariaLabel ?? `Aktionen für „${label}“`}
            >
              <MoreHorizontal aria-hidden className="size-4" />
            </TriggerButton>
          </TooltipTrigger>
        </DropdownMenuTrigger>
        <TooltipContent>Aktionen</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (!handsOff.current) return
          handsOff.current = false
          e.preventDefault()
        }}
      >
        {items.map(({ label: text, icon: Icon, onSelect, destructive, immediate }) => (
          <DropdownMenuItem
            key={text}
            variant={destructive ? 'destructive' : 'default'}
            className="gap-2 touch:min-h-10"
            disabled={disabled}
            aria-describedby={disabled ? disabledHintId : undefined}
            onSelect={() => {
              handsOff.current = !immediate
              onSelect()
            }}
          >
            <Icon aria-hidden className="size-4" />
            {text}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
