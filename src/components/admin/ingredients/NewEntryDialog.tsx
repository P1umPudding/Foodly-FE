// „Neuer Eintrag“ (#708): name, plural, category and synonyms of a catalog entry the draft adds, filled in from the
// group. Every spelling is checked against the catalog and the draft (`validateName`); a taken name offers to link the
// group to the entry that has it instead.
import { useId, useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@postxl/ui-components'
import type { Ingredient, IngredientCategory } from '../../../api/protocol'
import { validateName, type CatalogDraftV1, type DraftEntry, type NameConflict } from '../../../admin/catalogDraft'
import { INGREDIENT_CATEGORIES, INGREDIENT_CATEGORY_LABELS } from '../../../catalog/ingredientCategories'
import type { IngredientGroup } from '../../../admin/ingredientGrouping'
import { AdminField } from '../AdminField'
import { AdminFormDialog } from '../AdminFormDialog'

const AS: Record<NameConflict['as'], string> = { name: 'Name', plural: 'Plural', alias: 'Synonym' }
const conflictText = (value: string, c: NameConflict) => `„${value}“ gibt es schon (${AS[c.as]} von ${c.conflictWith}).`
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

// The suggestion's name and plural; the other spellings' cores (without amount) as synonyms, as far as they are free.
export function prefill(
  group: IngredientGroup,
  catalog: readonly Ingredient[],
  draft: CatalogDraftV1,
): { name: string; plural: string; aliases: string[] } {
  const name = group.suggestion.kind === 'new' ? group.suggestion.name : group.lead.core
  const plural = group.suggestion.kind === 'new' ? (group.suggestion.plural ?? '') : ''
  const aliases: string[] = []
  for (const m of group.members) {
    const core = m.core.trim()
    if (m.hasAmount || core === '' || same(core, name) || (plural && same(core, plural))) continue
    if (aliases.some((a) => same(a, core)) || validateName(core, catalog, draft)) continue
    aliases.push(core)
  }
  return { name, plural, aliases }
}

export function NewEntryDialog({
  open,
  onClose,
  onCloseAutoFocus,
  group,
  draft,
  catalog,
  onSave,
  onAssignInstead,
}: {
  open: boolean
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
  group: IngredientGroup
  draft: CatalogDraftV1
  catalog: readonly Ingredient[]
  onSave: (entry: DraftEntry) => void
  onAssignInstead: (ingredientName: string) => void
}) {
  const id = useId()
  const [initial] = useState(() => prefill(group, catalog, draft))
  const [name, setName] = useState(initial.name)
  const [plural, setPlural] = useState(initial.plural)
  const [category, setCategory] = useState<IngredientCategory | ''>('')
  const [aliases, setAliases] = useState(initial.aliases)
  const [alias, setAlias] = useState('')
  const [errors, setErrors] = useState<{ name?: string; plural?: string; category?: string; alias?: string }>({})
  // The entry a taken spelling belongs to: the group may better go there (spec, „Prüfung beim Eintragen“).
  const [offer, setOffer] = useState<string | null>(null)
  const clear = (field: keyof typeof errors) => setErrors((e) => ({ ...e, [field]: undefined }))

  const taken = (value: string) => validateName(value, catalog, draft)
  const addAlias = () => {
    const value = alias.trim()
    if (value === '') return
    const conflict = taken(value)
    const own = [name, plural, ...aliases].some((v) => v.trim() !== '' && same(v, value))
    if (conflict) setOffer(conflict.conflictWith)
    if (conflict || own) {
      setErrors((e) => ({
        ...e,
        alias: conflict ? conflictText(value, conflict) : `„${value}“ steht schon im Eintrag.`,
      }))
      return
    }
    setAliases((list) => [...list, value])
    setAlias('')
    setErrors((e) => ({ ...e, alias: undefined }))
  }
  const onAliasKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    // Enter adds the synonym, it doesn't send the form.
    e.preventDefault()
    addAlias()
  }

  const submit = () => {
    const next: typeof errors = {}
    const n = name.trim()
    const p = plural.trim()
    const nc = n === '' ? null : taken(n)
    if (n === '') next.name = 'Gib einen Namen ein.'
    else if (nc) next.name = conflictText(n, nc)
    const pc = p === '' || same(p, n) ? null : taken(p)
    if (pc) next.plural = conflictText(p, pc)
    if (category === '') next.category = 'Wähle eine Kategorie.'
    const clash = aliases.find((a) => same(a, n) || (p !== '' && same(a, p)))
    if (clash) next.alias = `„${clash}“ ist schon Name oder Plural.`
    setErrors(next)
    setOffer(nc?.conflictWith ?? pc?.conflictWith ?? null)
    if (Object.keys(next).length > 0 || category === '') return
    onSave({ name: n, plural: p === '' || same(p, n) ? null : p, category, aliases })
  }

  const err = (field: keyof typeof errors) => (errors[field] ? `${id}-${field}-error` : undefined)

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Neuer Eintrag"
      description={`Einen neuen Katalogeintrag für „${group.lead.text}“ in die Änderungsliste aufnehmen.`}
      submitLabel="In die Liste"
      pending={false}
      error={null}
      local
      onSubmit={submit}
    >
      <AdminField id={`${id}-name`} label="Name" error={errors.name ?? null} errorId={`${id}-name-error`}>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            clear('name')
            setOffer(null)
          }}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={err('name')}
          className="touch:h-10"
        />
      </AdminField>
      <AdminField
        id={`${id}-plural`}
        label="Plural (optional)"
        error={errors.plural ?? null}
        errorId={`${id}-plural-error`}
      >
        <Input
          id={`${id}-plural`}
          value={plural}
          onChange={(e) => {
            setPlural(e.target.value)
            clear('plural')
            setOffer(null)
          }}
          aria-invalid={errors.plural ? true : undefined}
          aria-describedby={err('plural')}
          className="touch:h-10"
        />
      </AdminField>
      <AdminField
        id={`${id}-category`}
        label="Kategorie"
        error={errors.category ?? null}
        errorId={`${id}-category-error`}
      >
        <Select
          value={category}
          onValueChange={(v) => {
            setCategory(v as IngredientCategory)
            clear('category')
          }}
        >
          <SelectTrigger
            id={`${id}-category`}
            className="w-full touch:h-10"
            aria-invalid={errors.category ? true : undefined}
            aria-describedby={err('category')}
          >
            <SelectValue placeholder="Kategorie wählen" />
          </SelectTrigger>
          <SelectContent>
            {INGREDIENT_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {INGREDIENT_CATEGORY_LABELS[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </AdminField>
      <AdminField id={`${id}-alias`} label="Synonyme" error={errors.alias ?? null} errorId={`${id}-alias-error`}>
        {aliases.length > 0 && (
          <ul aria-label="Synonyme" className="flex flex-wrap gap-1.5">
            {aliases.map((a) => (
              <li key={a} className="flex items-center gap-0.5 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-sm">
                {a}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 touch:size-10"
                  aria-label={`Synonym „${a}“ entfernen`}
                  onClick={() => setAliases((list) => list.filter((x) => x !== a))}
                >
                  <X aria-hidden className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            id={`${id}-alias`}
            value={alias}
            placeholder="Synonym hinzufügen"
            onChange={(e) => {
              setAlias(e.target.value)
              clear('alias')
            }}
            onKeyDown={onAliasKey}
            aria-invalid={errors.alias ? true : undefined}
            aria-describedby={err('alias')}
            className="touch:h-10"
          />
          <Button type="button" variant="outline" className="touch:h-10" onClick={addAlias}>
            Hinzufügen
          </Button>
        </div>
      </AdminField>
      {offer && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start touch:h-10"
          onClick={() => onAssignInstead(offer)}
        >
          Stattdessen zu {offer} zuordnen
        </Button>
      )}
    </AdminFormDialog>
  )
}
