// Every way to add items to the open list behind one plus, as with „Neues Rezept“ (#859): a button above the list on
// the desktop, the round one on the phone. The microphone (#837) stands next to it, on the phone above it.
import { forwardRef, useState, type Ref } from 'react'
import { BookOpen, CalendarDays, ListPlus, Mic, Plus } from 'lucide-react'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { FloatingButton, FloatingButtons } from '../FloatingButton'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

const TITLE = 'Hinzufügen'
const VOICE = 'Artikel einsprechen'

export const AddItemsMenu = forwardRef<
  HTMLButtonElement,
  {
    offline: boolean
    /** The text that says what works offline. */
    offlineHintId: string | undefined
    onAdd: (what: 'item' | 'recipe' | 'plan') => void
    /** Missing where speech can't be recognized: no microphone then. */
    onVoice?: () => void
    voiceRef?: Ref<HTMLButtonElement>
  }
>(function AddItemsMenu({ offline, offlineHintId, onAdd, onVoice, voiceRef }, ref) {
  const isDesktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  // Going offline closes the open menu for good: coming back must not bring it back.
  if (open && offline) setOpen(false)
  // aria-disabled offline, not disabled: focus returns here when a dialog closes.
  const locked = {
    'aria-disabled': offline || undefined,
    ...(offline && offlineHintId && { 'aria-describedby': offlineHintId }),
  }
  const menu = (
    <ResponsiveMenu
      title={TITLE}
      open={open && !offline}
      onOpenChange={(next) => setOpen(next && !offline)}
      trigger={
        isDesktop ? (
          <TriggerButton
            ref={ref}
            size="sm"
            variant="outline"
            className="shrink-0 gap-1.5 touch:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            {...locked}
          >
            <Plus aria-hidden className="size-4" />
            {TITLE}
          </TriggerButton>
        ) : (
          <FloatingButton
            ref={ref}
            aria-label={TITLE}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            {...locked}
          >
            <Plus aria-hidden className="size-6" />
          </FloatingButton>
        )
      }
      // Every entry opens a dialog, which places the focus.
      items={[
        { label: 'Neuer Artikel', icon: ListPlus, onSelect: () => onAdd('item'), focus: 'self' },
        { label: 'Aus Rezept', icon: BookOpen, onSelect: () => onAdd('recipe'), focus: 'self' },
        { label: 'Aus dem Plan', icon: CalendarDays, onSelect: () => onAdd('plan'), focus: 'self' },
      ]}
    />
  )
  const record = () => {
    if (!offline) onVoice?.()
  }
  if (!isDesktop)
    return (
      <FloatingButtons>
        {onVoice && (
          <FloatingButton
            ref={voiceRef}
            aria-label={VOICE}
            variant="outline"
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onClick={record}
            {...locked}
          >
            <Mic aria-hidden className="size-6" />
          </FloatingButton>
        )}
        {menu}
      </FloatingButtons>
    )
  if (!onVoice) return menu
  return (
    <div className="flex flex-wrap gap-2">
      <TriggerButton
        ref={voiceRef}
        size="sm"
        variant="outline"
        className="shrink-0 gap-1.5 touch:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        onClick={record}
        {...locked}
      >
        <Mic aria-hidden className="size-4" />
        {VOICE}
      </TriggerButton>
      {menu}
    </div>
  )
})
