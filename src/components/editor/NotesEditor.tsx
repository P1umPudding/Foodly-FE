import { useRef } from 'react'
import { Plus } from 'lucide-react'
import { TriggerButton } from '../TriggerButton'
import { RowMenu } from './RowMenu'
import { TagTextField } from './TagTextField'
import { useFieldRow } from './useFieldRow'
import { cn } from '@postxl/ui-components'
import { move, newNote } from '../../editor/draft'
import type { DraftNote } from '../../editor/draft'

// Notes in the editor's side column: a two-line field per note, moving and removing behind ⋮ (mockup `.ed-note`).
// Like a step, a note grows while edited and on phones hides its ⋮ meanwhile (#638).
export function NotesEditor({ notes, onChange }: { notes: DraftNote[]; onChange: (notes: DraftNote[]) => void }) {
  // After "Entfernen" the menu's trigger is gone; focus goes to "+ Notiz" instead of the page.
  const addButton = useRef<HTMLButtonElement>(null)
  return (
    <>
      {notes.map((note, i) => (
        <NoteRow
          key={note.key}
          index={i}
          text={note.text}
          count={notes.length}
          onText={(text) => onChange(notes.map((n) => (n.key === note.key ? { ...n, text } : n)))}
          onUp={() => onChange(move(notes, note.key, -1))}
          onDown={() => onChange(move(notes, note.key, 1))}
          onRemove={() => onChange(notes.filter((n) => n.key !== note.key))}
          onRemovedFocus={() => addButton.current?.focus()}
        />
      ))}
      <TriggerButton
        ref={addButton}
        variant="ghost"
        size="sm"
        className="gap-1.5 self-start text-muted-foreground touch:h-10"
        onClick={() => onChange([...notes, newNote()])}
      >
        <Plus className="size-4" />
        Notiz
      </TriggerButton>
    </>
  )
}

function NoteRow({
  index,
  text,
  count,
  onText,
  onUp,
  onDown,
  onRemove,
  onRemovedFocus,
}: {
  index: number
  text: string
  count: number
  onText: (text: string) => void
  onUp: () => void
  onDown: () => void
  onRemove: () => void
  onRemovedFocus: () => void
}) {
  const row = useFieldRow()
  return (
    <div
      className={cn(
        'mb-1.5 grid items-start',
        row.wide
          ? 'grid-cols-[minmax(0,1fr)_0px] gap-x-0'
          : 'grid-cols-[minmax(0,1fr)_30px] gap-1 touch:grid-cols-[minmax(0,1fr)_40px]',
        row.rowMotion,
      )}
    >
      <TagTextField
        multiline
        expandOnFocus
        onActiveChange={row.onActiveChange}
        aria-label={`Notiz ${index + 1}`}
        value={text}
        onValueChange={onText}
      />
      <div {...row.side}>
        <RowMenu
          label={`Notiz ${index + 1}: Aktionen`}
          canMoveUp={index > 0}
          canMoveDown={index < count - 1}
          onUp={onUp}
          onDown={onDown}
          onRemove={onRemove}
          onRemovedFocus={onRemovedFocus}
        />
      </div>
    </div>
  )
}
