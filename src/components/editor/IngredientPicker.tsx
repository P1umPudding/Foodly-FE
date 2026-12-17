import { useState } from 'react'
import { Search } from 'lucide-react'
import { useIngredients } from '../../catalog/CatalogProvider'
import { catalogForms } from '../../glossary/plural'
import type { Ingredient, IngredientId } from '../../api/protocol'
import { SuggestInput } from './SuggestInput'

const FREE_TEXT = '__freetext'

// The catalog is read-only (no create-ingredient endpoint), so anything not in it has to survive as free text, which
// is exactly what RecipeIngredient.text is for. What is typed stays local until it is committed (a hit is picked, the
// free-text entry chosen, or the field left with changed text): a stray keystroke on a catalog row must not drop the
// catalog link and its Zusatz, and autosave would store that right away. Escape reverts, and so does leaving the field
// empty: an empty name would make the save drop the whole row (Menge included); removing a row is "Entfernen".
export function IngredientPicker({
  value,
  text,
  onPick,
  onText,
  className,
  field,
  keepListInView,
  freeText = true,
}: {
  value: IngredientId | null
  text: string
  onPick: (id: IngredientId) => void
  onText: (text: string) => void
  className?: string
  // Passed on to the input, e.g. a caption's htmlFor and a hint in the phone sheet.
  field?: { id?: string; describedBy?: string; className?: string }
  keepListInView?: boolean
  // Without it the list offers catalog entries only (the admin's „Zuordnen“, #708); typed text still reaches onText.
  freeText?: boolean
}) {
  const { byId } = useIngredients()
  const [typed, setTyped] = useState<string | null>(null)

  const stored = value !== null ? (byId[value]?.name ?? '') : text
  const q = (typed ?? '').trim()
  const lower = q.toLowerCase()
  // No list for an empty field: Enter would otherwise silently link the first catalog entry.
  // Exact name first, then names starting with the text: Enter takes the first entry, and it must link the same entry
  // that leaving the field would ("Tomaten" before "Tomaten (gehackt)").
  // Plural and aliases find the entry too ("Zwiebeln", "Gemüsezwiebel"), ranked by the best of its spellings (#532);
  // within a level the name beats the plural and the plural an alias, so "Hähnchenbrust" links its own entry, not the
  // one listing it as an alias.
  const rank = (entry: Ingredient) =>
    Math.min(
      ...catalogForms(entry).map((form, i) => {
        const f = form.toLowerCase()
        const level = f === lower ? 0 : f.startsWith(lower) ? 1 : f.includes(lower) ? 2 : 3
        return level * 3 + Math.min(i, 2)
      }),
    )
  const matches =
    q === ''
      ? []
      : Object.values(byId)
          .map((entry) => ({ entry, rank: rank(entry) }))
          .filter((m) => m.rank < 9)
          .sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name, 'de'))
          .map((m) => m.entry)
  const exact = matches.find((i) => rank(i) < 3)

  const commitText = () => {
    setTyped(null)
    if (typed === null || q === '') return
    // A catalog name typed in full links that entry (the list offers no free-text entry for it either), and a case-only
    // change on a catalog row keeps its link and Zusatz. Free text takes any change, capitalisation included.
    if (exact) {
      if (exact.id !== value) onPick(exact.id)
    } else if (value !== null ? lower !== stored.toLowerCase() : q !== stored) {
      onText(q)
    }
  }

  return (
    <SuggestInput
      label="Zutat"
      placeholder="Zutat"
      className={className}
      id={field?.id}
      describedBy={field?.describedBy}
      inputClassName={field?.className}
      icon={<Search className="size-4" />}
      keepListInView={keepListInView}
      value={typed ?? stored}
      onValueChange={setTyped}
      suggestions={[
        ...matches.map((i) => ({ id: String(i.id), label: i.name })),
        ...(freeText && q !== '' && !exact ? [{ id: FREE_TEXT, label: `„${q}“ als Freitext übernehmen` }] : []),
      ]}
      onSelect={(id) => {
        if (id === FREE_TEXT) return commitText()
        onPick(Number(id))
        setTyped(null)
      }}
      onEscape={() => setTyped(null)}
      onEnter={commitText}
      onBlur={commitText}
    />
  )
}
