// The menu counterpart of ResponsivePanel: a dropdown on the desktop, a bottom sheet on the phone (#597), at the shell
// breakpoint. The entries are described once and rendered in either variant. The only place that uses postxl's
// DropdownMenu, apart from the desktop-only SortMenu.
import { Fragment, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { LucideIcon } from 'lucide-react'
import { Check } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SheetTrigger,
  Switch,
  cn,
} from '@postxl/ui-components'
import { BottomSheet, BottomSheetRoot } from './BottomSheet'
import { Tooltip, TooltipContent, TooltipTrigger } from './Tooltip'
import { useIsDesktop } from '../hooks/useIsDesktop'

export type MenuItem = {
  label: string
  // Where labels can repeat (group names); otherwise the label tells the entries apart.
  key?: string
  icon?: LucideIcon
  onSelect: () => void
  destructive?: boolean
  // A line above it.
  separated?: boolean
  // Can't be chosen, and the keyboard skips it.
  disabled?: boolean
  // Can't be chosen either (offline), but the keyboard reaches it, so its hint (`describedBy`) is read out.
  blocked?: boolean
  // The id of the text that says why it can't be chosen.
  describedBy?: string
  // An entry with a state. `toggle` shows on and off as a switch (docs/design.md §3) and, like `check` (one of several
  // that can be on together), leaves the menu open; `radio` is one choice out of the neighbouring radio entries.
  state?: 'toggle' | 'check' | 'radio'
  checked?: boolean
  // Where the focus goes after the action; by default back to the trigger. 'self': the action places it (it opens a
  // dialog or another page). A function: places it, called once the action's result is rendered.
  focus?: 'self' | (() => void)
}

type ResponsiveMenuProps = {
  // Rendered via asChild, so it must forward its ref: Radix anchors the dropdown and returns focus through it.
  trigger: ReactElement
  // The sheet's title; the menu's name for screen readers.
  title: string
  items: MenuItem[]
  // Below the entries, e.g. why one of them can't be chosen.
  note?: ReactNode
  align?: 'start' | 'center' | 'end'
  // Explains the trigger; `tooltipOpen={false}` keeps it shut.
  tooltip?: string
  tooltipOpen?: false
  // The trigger does nothing.
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  // Desktop: a press outside the dropdown.
  onInteractOutside?: (e: Event) => void
  // Desktop: classes of the dropdown.
  className?: string
}

const keyOf = (item: MenuItem) => item.key ?? item.label
const staysOpen = (item: MenuItem) => item.state === 'toggle' || item.state === 'check'
const inert = (item: MenuItem) => item.disabled === true || item.blocked === true

export function ResponsiveMenu({
  trigger,
  title,
  items,
  note,
  align = 'end',
  tooltip,
  tooltipOpen,
  disabled,
  open: openProp,
  onOpenChange,
  onInteractOutside,
  className,
}: ResponsiveMenuProps) {
  const isDesktop = useIsDesktop()
  // One state for both variants, so an open menu survives a resize across the breakpoint.
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  const setOpen = (next: boolean) => {
    if (next && disabled) return
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  // The entry that closed the menu. On the phone it runs only once the sheet is gone: a dialog it opens would otherwise
  // fight the closing sheet over focus and the body's pointer-events.
  const chosen = useRef<MenuItem | null>(null)

  const onCloseAutoFocus = (e: Event) => {
    const item = chosen.current
    chosen.current = null
    if (item === null) return
    if (item.focus !== undefined) e.preventDefault()
    if (!isDesktop) flushSync(item.onSelect)
    if (typeof item.focus === 'function') item.focus()
  }

  const Trigger = isDesktop ? DropdownMenuTrigger : SheetTrigger
  const triggerNode =
    tooltip === undefined ? (
      <Trigger asChild disabled={disabled}>
        {trigger}
      </Trigger>
    ) : (
      <Tooltip open={tooltipOpen}>
        {/* The menu's trigger outside: postxl's triggers don't forward refs, so it can't sit under TooltipTrigger. */}
        <Trigger asChild disabled={disabled}>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        </Trigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    )

  if (isDesktop) {
    return (
      // Not modal: a modal menu opening a modal dialog can leave pointer-events: none on the body.
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
        {triggerNode}
        <DropdownMenuContent
          align={align}
          className={className}
          onCloseAutoFocus={onCloseAutoFocus}
          onInteractOutside={onInteractOutside}
        >
          {groupRadios(items).map((entry) =>
            Array.isArray(entry) ? (
              <Fragment key={keyOf(entry[0])}>
                {entry[0].separated && <DropdownMenuSeparator />}
                <DropdownMenuRadioGroup value={entry.filter((i) => i.checked).map(keyOf)[0] ?? ''}>
                  {entry.map((item) => (
                    <DropdownItem key={keyOf(item)} item={item} onChoose={() => (chosen.current = item)} />
                  ))}
                </DropdownMenuRadioGroup>
              </Fragment>
            ) : (
              <Fragment key={keyOf(entry)}>
                {entry.separated && <DropdownMenuSeparator />}
                <DropdownItem item={entry} onChoose={() => (chosen.current = entry)} />
              </Fragment>
            ),
          )}
          {note}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <BottomSheetRoot open={open} onOpenChange={setOpen}>
      {triggerNode}
      <BottomSheet expandable title={title} description="Eintrag auswählen" onCloseAutoFocus={onCloseAutoFocus}>
        <div role="menu" aria-label={title} className="flex flex-col">
          {items.map((item) => (
            <Fragment key={keyOf(item)}>
              {item.separated && <div role="separator" className="my-1 h-px bg-divider" />}
              <div role="none" className="relative">
                <Button
                  role={item.state ? (item.state === 'radio' ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'}
                  aria-checked={item.state && item.checked === true}
                  variant="ghost"
                  disabled={item.disabled}
                  aria-disabled={inert(item) || undefined}
                  aria-describedby={item.describedBy}
                  className={cn(
                    'h-auto min-h-12 w-full justify-start gap-3 px-2 py-2 text-left has-[>svg]:px-2 whitespace-normal aria-disabled:opacity-50',
                    item.destructive && 'text-destructive hover:text-destructive',
                    item.state === 'toggle' && 'pr-14',
                  )}
                  onClick={() => {
                    // The sheet still takes taps while it slides out; a second one must not run another entry.
                    if (inert(item) || !open) return
                    if (staysOpen(item)) return item.onSelect()
                    chosen.current = item
                    setOpen(false)
                  }}
                >
                  {item.icon && <item.icon aria-hidden className="size-4" />}
                  <span className="min-w-0 flex-1 break-words">{item.label}</span>
                  {item.state !== undefined && item.state !== 'toggle' && item.checked && (
                    <Check aria-hidden className="size-4" />
                  )}
                </Button>
                {/* Beside the entry, not in it: the switch is a button itself. */}
                {item.state === 'toggle' && (
                  <StateSwitch on={item.checked === true} className="absolute top-1/2 right-2 -translate-y-1/2" />
                )}
              </div>
            </Fragment>
          ))}
        </div>
        {note}
      </BottomSheet>
    </BottomSheetRoot>
  )
}

// Neighbouring radio entries belong to one group.
function groupRadios(items: MenuItem[]): (MenuItem | MenuItem[])[] {
  const groups: (MenuItem | MenuItem[])[] = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (item.state !== 'radio') groups.push(item)
    else if (Array.isArray(last) && !item.separated) last.push(item)
    else groups.push([item])
  }
  return groups
}

// Display only: the entry itself is the control.
function StateSwitch({ on, className }: { on: boolean; className: string }) {
  return <Switch checked={on} aria-hidden tabIndex={-1} className={cn('pointer-events-none', className)} />
}

function DropdownItem({ item, onChoose }: { item: MenuItem; onChoose: () => void }) {
  const common = {
    disabled: item.disabled,
    'aria-disabled': inert(item) || undefined,
    'aria-describedby': item.describedBy,
    className: 'gap-2 aria-disabled:opacity-50 touch:min-h-10',
    onSelect: (e: Event) => {
      if (staysOpen(item)) e.preventDefault()
      if (inert(item)) return
      if (!staysOpen(item)) onChoose()
      item.onSelect()
    },
  }
  const content = (
    <>
      {item.icon && <item.icon aria-hidden className="size-4" />}
      {item.state === 'toggle' ? <span className="flex-1">{item.label}</span> : item.label}
    </>
  )
  if (item.state === 'radio') {
    return (
      <DropdownMenuRadioItem {...common} value={keyOf(item)}>
        {content}
      </DropdownMenuRadioItem>
    )
  }
  if (item.state === 'check') {
    return (
      <DropdownMenuCheckboxItem {...common} checked={item.checked}>
        {content}
      </DropdownMenuCheckboxItem>
    )
  }
  // A plain item with the checkbox role: postxl's checkbox item reserves an indent on the left for its tick, but the
  // icon belongs there and the state goes right.
  const toggle = item.state === 'toggle' && { role: 'menuitemcheckbox', 'aria-checked': item.checked === true }
  return (
    <DropdownMenuItem {...common} {...toggle} variant={item.destructive ? 'destructive' : 'default'}>
      {content}
      {item.state === 'toggle' && <StateSwitch on={item.checked === true} className="ml-2" />}
    </DropdownMenuItem>
  )
}
