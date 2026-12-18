// „Verschieben“ of one spelling (#709): into another group of the running view, chosen by searching the lead texts.
import { useId, useState } from 'react'
import { Search } from 'lucide-react'
import type { IngredientGroup, IngredientGroupMember } from '../../../admin/ingredientGrouping'
import { SuggestInput } from '../../editor/SuggestInput'
import { AdminField } from '../AdminField'
import { AdminFormDialog } from '../AdminFormDialog'
import { countText } from '../format'

// Enough to choose from; a longer list means typing more.
const MAX_HITS = 20

export function MoveDialog({
  open,
  onClose,
  onCloseAutoFocus,
  member,
  groups,
  onMove,
}: {
  open: boolean
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
  member: IngredientGroupMember
  // every group but the spelling's own
  groups: readonly IngredientGroup[]
  onMove: (target: IngredientGroup) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<IngredientGroup | null>(null)
  const [error, setError] = useState<string | null>(null)

  const q = text.trim().toLowerCase()
  // Leads starting with the text first, then the ones containing it; within that the most used groups first (the
  // view's default order).
  const hits =
    q === '' || picked
      ? []
      : groups
          .map((g) => ({ g, at: g.lead.text.toLowerCase().indexOf(q) }))
          .filter((h) => h.at >= 0)
          .sort((a, b) => Number(a.at > 0) - Number(b.at > 0))
          .slice(0, MAX_HITS)
          .map((h) => h.g)

  const pick = (g: IngredientGroup) => {
    setPicked(g)
    setText(g.lead.text)
    setError(null)
  }

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={(e) => {
        // The first Escape in an open suggestion list only closes the list (see SuggestInput).
        if ((e.target as Element | null)?.matches('[role=combobox][aria-expanded=true]')) e.preventDefault()
      }}
      title="Verschieben"
      description={`„${member.text}“ in eine andere Gruppe verschieben.`}
      submitLabel="Verschieben"
      pending={false}
      error={null}
      local
      onSubmit={() => {
        // A lead typed in full counts as chosen (Enter after Escape closed the list submits right away).
        const exact = groups.filter((g) => g.lead.text.toLowerCase() === q)
        const target = picked ?? (exact.length === 1 ? exact[0] : null)
        if (!target) {
          setError('Wähle eine Gruppe aus der Liste.')
          return
        }
        onMove(target)
      }}
    >
      <p className="text-sm text-muted-foreground">Gilt nur für diese Ansicht. Nach dem Neuladen wird neu gruppiert.</p>
      <AdminField id={`${id}-target`} label="Gruppe" error={error} errorId={`${id}-error`}>
        <SuggestInput
          id={`${id}-target`}
          label="Gruppe"
          placeholder="Leittext suchen"
          icon={<Search className="size-4" />}
          inputClassName="touch:h-10"
          describedBy={error ? `${id}-error` : undefined}
          value={text}
          onValueChange={(next) => {
            setText(next)
            setPicked(null)
            setError(null)
          }}
          suggestions={hits.map((g) => ({
            id: g.bucket,
            // The numbers tell groups with the same lead apart.
            // One span: the option is a flex row, which would drop the space between two.
            label: (
              <span>
                {g.lead.text}{' '}
                <span className="text-muted-foreground">
                  · {g.members.length > 1 && `${g.members.length} Schreibweisen, `}
                  {countText(g.lines, 'Zeile', 'Zeilen')}
                </span>
              </span>
            ),
          }))}
          onSelect={(bucket) => {
            const g = groups.find((x) => x.bucket === bucket)
            if (g) pick(g)
          }}
        />
      </AdminField>
      {q !== '' && !picked && hits.length === 0 && (
        <p className="text-sm text-muted-foreground">Keine Gruppe gefunden.</p>
      )}
    </AdminFormDialog>
  )
}
