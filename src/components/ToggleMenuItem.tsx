// An on/off entry for an ⋯ menu (design.md §3, #520): icon left in the same column as the other entries' icons, the
// state right as a switch that shows "off" too. postxl's DropdownMenuCheckboxItem reserves an empty left indent for
// its tick instead, so this is a plain item with the checkbox role. The switch is display only.
import type { ReactNode } from 'react'
import { DropdownMenuItem, Switch } from '@postxl/ui-components'

export function ToggleMenuItem({
  checked,
  onCheckedChange,
  icon,
  children,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <DropdownMenuItem
      role="menuitemcheckbox"
      aria-checked={checked}
      className="gap-2"
      onSelect={(e) => {
        // Keeps the menu open, so the new state shows right away.
        e.preventDefault()
        onCheckedChange(!checked)
      }}
    >
      {icon}
      <span className="flex-1">{children}</span>
      <Switch checked={checked} aria-hidden tabIndex={-1} className="pointer-events-none ml-2" />
    </DropdownMenuItem>
  )
}
