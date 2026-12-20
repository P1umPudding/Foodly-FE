// The menu counterpart of ResponsivePanel: a dropdown on the desktop, a bottom sheet on the phone (#597), at the shell
// breakpoint. The entries are described once and rendered in either variant. First used by „Neues Rezept“ (#644);
// #597 extends it (checked, destructive, separators) and moves the other menus over.
import { useRef, useState, type ReactElement } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetTrigger,
} from '@postxl/ui-components'
import { BottomSheet } from './BottomSheet'
import { useIsDesktop } from '../hooks/useIsDesktop'

export type MenuItem = {
  label: string
  icon: LucideIcon
  onSelect: () => void
  disabled?: boolean
}

export function ResponsiveMenu({
  trigger,
  title,
  items,
  align = 'end',
}: {
  // Rendered via asChild, so it must forward its ref: Radix anchors the dropdown and returns focus through it.
  trigger: ReactElement
  // The sheet's title; the menu's name for screen readers in both variants.
  title: string
  items: MenuItem[]
  align?: 'start' | 'center' | 'end'
}) {
  const isDesktop = useIsDesktop()
  const [sheetOpen, setSheetOpen] = useState(false)
  // Set by a choice: every entry navigates or opens a dialog, which places the focus itself, so the menu must not put
  // it back on the trigger first. On the phone the action also waits for the sheet to close (see onCloseAutoFocus).
  const chosen = useRef<MenuItem | null>(null)

  const takeFocus = (e: Event) => {
    const item = chosen.current
    if (item === null) return
    chosen.current = null
    e.preventDefault()
    if (!isDesktop) item.onSelect()
  }

  if (isDesktop) {
    return (
      // Not modal: a modal menu opening a modal dialog can leave pointer-events: none on the body (AdminRowMenu).
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align={align} onCloseAutoFocus={takeFocus}>
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              className="gap-2 touch:min-h-10"
              disabled={item.disabled}
              onSelect={() => {
                chosen.current = item
                item.onSelect()
              }}
            >
              <item.icon aria-hidden className="size-4" />
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  // The action runs once the modal sheet is gone: a dialog it opens would otherwise fight the closing sheet over
  // focus and the body's pointer-events.
  return (
    <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <BottomSheet title={title} description={`Aktionen: ${title}`} onCloseAutoFocus={takeFocus}>
        <div role="menu" aria-label={title} className="flex flex-col">
          {items.map((item) => (
            <Button
              key={item.label}
              role="menuitem"
              variant="ghost"
              disabled={item.disabled}
              className="h-12 w-full justify-start gap-3 px-2"
              onClick={() => {
                chosen.current = item
                setSheetOpen(false)
              }}
            >
              <item.icon aria-hidden className="size-4" />
              {item.label}
            </Button>
          ))}
        </div>
      </BottomSheet>
    </Sheet>
  )
}
