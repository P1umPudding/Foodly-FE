// The bar over the on-screen keyboard (#642): on touch, „Tag einfügen“ lives here instead of in every text field. It
// shows while a field that takes tags is focused and the keyboard is open, and stays while its own panel is open (that
// takes the focus from the field). Built for more actions later (`actions`); today it has this one.
// Since #760 no full-width bar: the actions float at the right over the keyboard and leave the content beside them
// visible; later actions go first in `actions` (left of „Tag“), so the tab order follows the screen.
// Position: `--vv-inset` lifts it over a keyboard that overlays the page (browsers); where the page shrinks for the
// keyboard instead (e.g. an Android WebView with adjustResize) the inset stays 0 and the
// group floats 0.5rem over the keyboard's edge.
import { useRef, useState, type ReactNode } from 'react'
import { Tag as TagGlyph } from 'lucide-react'
import { useTagInsertTarget, type TagInsertTarget } from '../../editor/tagInsertTarget'
import { useKeyboardOpen, useVisualViewportInset } from '../../hooks/useVisualViewportInset'
import { ResponsivePanel } from '../ResponsivePanel'
import { TriggerButton } from '../TriggerButton'
import { TAG_INSERT_SHEET, TagInsertPanel } from './TagTextField'

export function KeyboardBar() {
  const target = useTagInsertTarget()
  const keyboard = useKeyboardOpen()
  const insetRef = useVisualViewportInset<HTMLDivElement>()
  // The field the open panel works on: opening it blurs the field, which leaves the store.
  const held = useRef<TagInsertTarget | null>(null)
  const [open, setOpen] = useState(false)
  // Until a sheet closed without a pick has slid out. After a pick the field takes the focus back at once, while the tap
  // still counts for bringing up the keyboard.
  const [sliding, setSliding] = useState(false)

  if (!open && !sliding && (target === null || !keyboard)) return null

  const actions: { key: string; node: ReactNode }[] = [
    {
      key: 'tag',
      node: (
        <ResponsivePanel
          open={open}
          onOpenChange={(next) => {
            if (next) held.current = target
            setSliding(!next)
            setOpen(next)
          }}
          trigger={
            // 40 px: a tap target on touch (docs/design.md §7). Floating, so an opaque surface (outline is see-through
            // in dark mode) and shadow-md (shadow-sm is deliberately empty).
            <TriggerButton
              variant="outline"
              size="sm"
              aria-label="Tag einfügen"
              className="h-10 gap-1.5 rounded-md bg-background shadow-md dark:bg-background"
            >
              <TagGlyph aria-hidden className="size-4" />
              Tag
            </TriggerButton>
          }
          popover={{ align: 'end', className: 'w-72 p-0', 'aria-label': 'Tag einfügen' }}
          sheet={TAG_INSERT_SHEET}
          // Back to the field (after an insert with the caret behind the token): the trigger may be gone with the bar.
          onCloseAutoFocus={(e) => {
            setSliding(false)
            if (held.current?.refocus()) e.preventDefault()
            held.current = null
          }}
        >
          <TagInsertPanel
            onTake={(name) => {
              if (held.current?.insert(name)) setOpen(false)
            }}
          />
        </ResponsivePanel>
      ),
    },
  ]

  return (
    <div
      ref={insetRef}
      role="toolbar"
      aria-label="Eingabehilfen"
      // A tap on the bar must not take the focus (and the keyboard) from the field. Only the bar itself: its panel's
      // events bubble here too (React portals), and the search there must take the focus.
      onPointerDown={(e) => {
        if (e.currentTarget.contains(e.target as Node)) e.preventDefault()
      }}
      onMouseDown={(e) => {
        if (e.currentTarget.contains(e.target as Node)) e.preventDefault()
      }}
      // 8 px above the keyboard, right-aligned. TagTextField keeps the field in use clear of it (scroll-mb 3.5rem).
      className="fixed right-[calc(0.5rem+env(safe-area-inset-right))] bottom-[calc(var(--vv-inset,0px)+0.5rem)] z-40 flex items-center justify-end gap-2"
    >
      {actions.map((a) => (
        <div key={a.key}>{a.node}</div>
      ))}
    </div>
  )
}
