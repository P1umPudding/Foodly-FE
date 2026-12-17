// „Zuordnen zu …“ and „Übernehmen“ of an uncertain suggestion (#708): pick the catalog entry (the editor's search) and
// decide about the synonym. The checkbox shows only when linking would store one (`aliasPreview` `new`); a sure hit
// stores none, a spelling another entry has can't become one.
import { useId, useState } from 'react'
import { Button, Checkbox, Label } from '@postxl/ui-components'
import type { Ingredient } from '../../../api/protocol'
import { aliasPreview, type CatalogDraftV1 } from '../../../admin/catalogDraft'
import type { IngredientGroup } from '../../../admin/ingredientGrouping'
import { IngredientPicker } from '../../editor/IngredientPicker'
import { AdminField } from '../AdminField'
import { AdminFormDialog } from '../AdminFormDialog'

export function AssignDialog({
  open,
  onClose,
  onCloseAutoFocus,
  group,
  draft,
  catalog,
  initialName,
  saveAliasDefault,
  onAssign,
}: {
  open: boolean
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
  group: IngredientGroup
  draft: CatalogDraftV1
  catalog: readonly Ingredient[]
  // the suggestion (Übernehmen) or a name the new-entry dialog ran into
  initialName: string | null
  saveAliasDefault: boolean
  onAssign: (ingredientName: string, saveAlias: boolean) => void
}) {
  const id = useId()
  const initial = initialName === null ? undefined : catalog.find((e) => e.name === initialName)
  const [picked, setPicked] = useState<Ingredient | undefined>(initial)
  // A name only the draft knows (a new entry) can't be picked from the catalog search; it stays as text.
  const [text, setText] = useState(initial ? '' : (initialName ?? ''))
  const [saveAlias, setSaveAlias] = useState(saveAliasDefault)
  const [error, setError] = useState<string | null>(null)

  // The catalog search knows only the catalog; a new entry of the draft matches by any of its spellings.
  const typed = text.trim().toLowerCase()
  const draftEntry = picked
    ? undefined
    : draft.newEntries.find((e) => [e.name, e.plural ?? '', ...e.aliases].some((v) => v.toLowerCase() === typed))
  const targetName = picked?.name ?? draftEntry?.name ?? null
  const preview = targetName === null ? null : aliasPreview(draft, group.members, targetName, catalog)

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={(e) => {
        // The first Escape in an open suggestion list only closes the list (see SuggestInput).
        if ((e.target as Element | null)?.matches('[role=combobox][aria-expanded=true]')) e.preventDefault()
      }}
      title="Zuordnen"
      description={`„${group.lead.text}“ einer Zutat aus dem Katalog zuordnen.`}
      submitLabel="Zuordnen"
      pending={false}
      error={null}
      local
      onSubmit={() => {
        if (targetName === null) {
          setError('Wähle eine Zutat aus dem Katalog oder einen neuen Eintrag.')
          return
        }
        onAssign(targetName, preview?.state === 'new' && saveAlias)
      }}
    >
      <p className="text-sm text-muted-foreground">
        „{group.lead.text}“{group.members.length > 1 && ` und ${group.members.length - 1} weitere Schreibweisen`}
      </p>
      <AdminField id={`${id}-target`} label="Zutat" error={error} errorId={`${id}-error`}>
        <IngredientPicker
          freeText={false}
          value={picked?.id ?? null}
          text={text}
          onPick={(ingredientId) => {
            setPicked(catalog.find((e) => e.id === ingredientId))
            setText('')
            setError(null)
          }}
          onText={(next) => {
            setPicked(undefined)
            setText(next)
            setError(null)
          }}
          field={{ id: `${id}-target`, describedBy: error ? `${id}-error` : undefined, className: 'touch:h-10' }}
        />
      </AdminField>
      {draft.newEntries.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted-foreground">Oder ein neuer Eintrag aus der Änderungsliste:</p>
          <div className="flex flex-wrap gap-1.5">
            {draft.newEntries.map((e) => (
              <Button
                key={e.name}
                type="button"
                size="sm"
                variant={draftEntry?.name === e.name ? 'default' : 'outline'}
                aria-pressed={draftEntry?.name === e.name}
                className="touch:h-10"
                onClick={() => {
                  setPicked(undefined)
                  setText(e.name)
                  setError(null)
                }}
              >
                {e.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      {preview?.state === 'new' && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-alias`}
            checked={saveAlias}
            onChange={(e) => setSaveAlias(e.target.checked)}
            checkIcon="check"
            className="shrink-0 gap-0"
          />
          <Label htmlFor={`${id}-alias`} className="leading-[inherit]">
            „{preview.alias}“ als Synonym speichern
          </Label>
        </div>
      )}
      {preview?.state === 'conflict' && (
        <p className="text-sm text-muted-foreground">
          „{preview.alias}“ ist schon eine Schreibweise von {preview.conflictWith} und wird kein Synonym.
        </p>
      )}
      {group.members.some((m) => m.hasAmount) && (
        <p className="text-sm text-muted-foreground">Schreibweisen mit Menge werden nicht verknüpft.</p>
      )}
    </AdminFormDialog>
  )
}
