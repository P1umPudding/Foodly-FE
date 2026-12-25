import { useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { useIngredients } from '../../catalog/CatalogProvider'
import { catalogMatches, matchedAlias } from '../../editor/catalogMatches'
import type { IngredientId } from '../../api/protocol'
import { FreeTextMarker, isFreeText } from './FreeTextMarker'
import { SuggestInput, type SuggestInputHandle } from './SuggestInput'

const FREE_TEXT = '__freetext'

// The catalog is read-only (no create-ingredient endpoint), so anything not in it has to survive as free text, which
// is exactly what RecipeIngredient.text is for. What is typed stays local until it is committed (a hit is picked, the
// free-text entry chosen, or the field left with changed text): a stray keystroke on a catalog row must not drop the
// catalog link and its Zusatz, and autosave would store that right away. Escape reverts, and so does leaving the field
// empty: an empty name would make the save drop the whole row (Menge included); removing a row is "Entfernen".
export function IngredientPicker({
  value,
  displayName = null,
  text,
  onPick,
  onText,
  className,
  field,
  keepListInView,
  freeText = true,
  marker,
}: {
  value: IngredientId | null
  // The alias the entry was picked by (#608), shown instead of its name.
  displayName?: string | null
  text: string
  onPick: (id: IngredientId, displayName: string | null) => void
  onText: (text: string) => void
  className?: string
  // Passed on to the input, e.g. a caption's htmlFor and a hint in the phone sheet.
  field?: { id?: string; describedBy?: string; className?: string }
  keepListInView?: boolean
  // Without it the list offers catalog entries only (the admin's „Zuordnen“, #708); typed text still reaches onText.
  freeText?: boolean
  // Marks free text (#606): with a tooltip, or `plain` where the caller writes the hint out (phone sheet).
  marker?: 'tooltip' | 'plain'
}) {
  const { byId } = useIngredients()
  const [typed, setTyped] = useState<string | null>(null)
  // The marker opened the suggestions for the stored free text. Not `typed`: leaving the field again without choosing
  // must change nothing, while typed text is committed.
  const [asked, setAsked] = useState(false)
  const suggest = useRef<SuggestInputHandle>(null)

  const stored = value !== null ? displayName || (byId[value]?.name ?? '') : text
  const q = (typed ?? (asked ? stored : '')).trim()
  const lower = q.toLowerCase()
  const { matches, exact } = catalogMatches(Object.values(byId), q)

  const commitText = () => {
    setTyped(null)
    setAsked(false)
    if (typed === null || q === '') return
    // A catalog name typed in full links that entry (the list offers no free-text entry for it either), and a case-only
    // change on a catalog row keeps its link and Zusatz. Free text takes any change, capitalisation included.
    if (value !== null && lower === stored.toLowerCase()) return
    if (exact) {
      const alias = matchedAlias(exact, q)
      if (exact.id !== value || alias !== displayName) onPick(exact.id, alias)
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
      handle={suggest}
      action={
        marker &&
        isFreeText({ ingredient: value, text }) && (
          <FreeTextMarker
            tooltip={marker === 'tooltip'}
            onActivate={() => {
              // A field just emptied asks for the stored text, too.
              if (q === '') setTyped(null)
              setAsked(true)
              suggest.current?.open()
            }}
          />
        )
      }
      keepListInView={keepListInView}
      value={typed ?? stored}
      onValueChange={setTyped}
      suggestions={[
        ...matches.map((i) => {
          const alias = matchedAlias(i, q)
          return { id: String(i.id), label: alias ? `${alias} · ${i.name}` : i.name }
        }),
        ...(freeText && q !== '' && !exact ? [{ id: FREE_TEXT, label: `„${q}“ als Freitext übernehmen` }] : []),
      ]}
      onSelect={(id) => {
        if (id === FREE_TEXT) return commitText()
        const entry = byId[Number(id)]
        onPick(Number(id), entry ? matchedAlias(entry, q) : null)
        setTyped(null)
        setAsked(false)
      }}
      onEscape={() => {
        setTyped(null)
        setAsked(false)
      }}
      onEnter={commitText}
      onBlur={commitText}
    />
  )
}
