import { useEffect, useRef } from 'react'
import { StickyNote } from 'lucide-react'
import { foodly } from '../../api'
import type { RecipeId } from '../../api/protocol'
import { useRequest } from '../../hooks/useRequest'
import { ResponsivePanel } from '../ResponsivePanel'
import { NoteText } from '../recipe/NoteText'
import { TriggerButton } from '../TriggerButton'

// The private note in cook mode, read-only (edited on the detail page). Nothing shows while loading, on error or
// without a note, so the header doesn't jump. Its open state is cook mode's, which holds the arrow keys meanwhile.
export function CookNote({
  recipeId,
  open,
  onOpenChange,
}: {
  recipeId: RecipeId
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { data: note } = useRequest(() => foodly.getMyNote(recipeId), [recipeId])
  // Gone while open (cook mode's header changing): don't leave the arrow keys held.
  const openChange = useRef(onOpenChange)
  openChange.current = onOpenChange
  useEffect(() => {
    return () => openChange.current(false)
  }, [])
  if (!note?.trim()) return null
  return (
    <ResponsivePanel
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <TriggerButton variant="outline" size="sm" className="gap-1.5 touch:h-10">
          <StickyNote className="size-4" aria-hidden />
          <span className="phone:sr-only">Meine Notiz</span>
        </TriggerButton>
      }
      popover={{ align: 'end', className: 'w-80', 'aria-label': 'Meine Notiz' }}
      sheet={{ title: 'Meine Notiz', description: 'Deine private Notiz zu diesem Rezept' }}
    >
      {(variant) => (
        <>
          {variant === 'popover' && <h2 className="mb-2 text-sm font-semibold text-foreground">Meine Notiz</h2>}
          <NoteText>{note}</NoteText>
        </>
      )}
    </ResponsivePanel>
  )
}
